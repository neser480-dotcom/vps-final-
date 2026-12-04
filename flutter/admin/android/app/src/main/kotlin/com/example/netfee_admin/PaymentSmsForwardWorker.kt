package com.example.netfee_admin

import android.provider.Settings
import androidx.work.Worker
import androidx.work.WorkerParameters
import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

class PaymentSmsForwardWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {
    override fun doWork(): Result {
        val config = SmsForwarderStore.read(applicationContext)
        if (!config.optBoolean("enabled", false)) return Result.success()

        val endpoint = config.optString("endpoint")
        val token = config.optString("token")
        if (!endpoint.startsWith("https://") || token.length < 32) return Result.failure()

        var connection: HttpURLConnection? = null
        return try {
            val url = URL(endpoint)
            if (url.protocol != "https") return Result.failure()
            connection = url.openConnection() as HttpsURLConnection
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 15000
            connection.doOutput = true
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            connection.setRequestProperty("Accept", "application/json")

            val encryptedPayload = inputData.getString("encrypted_payload")
                ?: return Result.failure()
            val sms = JSONObject(
                SmsForwarderStore.decryptPayload(applicationContext, encryptedPayload)
            )
            val payload = JSONObject()
                .put("device_id", Settings.Secure.getString(
                    applicationContext.contentResolver,
                    Settings.Secure.ANDROID_ID
                ) ?: "android-device")
                .put("sender", sms.optString("sender"))
                .put("message", sms.optString("message"))
                .put("received_at", sms.optString("received_at"))
                .toString()

            connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            when {
                status in 200..299 -> Result.success()
                status == 408 || status == 429 || status >= 500 -> Result.retry()
                else -> {
                    Log.w("PaymentSmsForward", "SMS gateway rejected request: HTTP $status")
                    Result.failure()
                }
            }
        } catch (error: Exception) {
            Log.w("PaymentSmsForward", "SMS forwarding failed; WorkManager will retry", error)
            Result.retry()
        } finally {
            connection?.disconnect()
        }
    }
}
