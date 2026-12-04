package com.example.netfee_admin

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject

class MainActivity : FlutterActivity() {
    private val channelName = "amaderbill/sms_forwarder"
    private val permissionRequestCode = 7421
    private var permissionResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getConfig" -> {
                        val config = SmsForwarderStore.read(this)
                        result.success(
                            mapOf(
                                "endpoint" to config.optString("endpoint", "https://app.amaderbill.com/api/payment-gateway/sms/inbox"),
                                "token" to config.optString("token", ""),
                                "senders" to config.optString("senders", "bKash,NAGAD,DBBL,ROCKET,16216,16167,16247"),
                                "enabled" to config.optBoolean("enabled", false)
                            )
                        )
                    }
                    "hasSmsPermission" -> result.success(hasSmsPermission())
                    "requestSmsPermission" -> requestSmsPermission(result)
                    "saveConfig" -> {
                        val endpoint = call.argument<String>("endpoint")?.trim().orEmpty()
                        val token = call.argument<String>("token")?.trim().orEmpty()
                        val senders = call.argument<String>("senders")?.trim().orEmpty()
                        val enabled = call.argument<Boolean>("enabled") ?: false

                        if (!endpoint.startsWith("https://", ignoreCase = true)) {
                            result.error("INVALID_ENDPOINT", "Only HTTPS endpoints are allowed.", null)
                        } else if (token.length < 32) {
                            result.error("INVALID_TOKEN", "Gateway token must contain at least 32 characters.", null)
                        } else if (senders.isEmpty()) {
                            result.error("INVALID_SENDERS", "At least one SMS sender ID is required.", null)
                        } else if (enabled && !hasSmsPermission()) {
                            result.error("SMS_PERMISSION_REQUIRED", "Grant SMS permission before enabling forwarding.", null)
                        } else {
                            val config = JSONObject()
                                .put("endpoint", endpoint)
                                .put("token", token)
                                .put("senders", senders)
                                .put("enabled", enabled)
                            SmsForwarderStore.write(this, config)
                            result.success(true)
                        }
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun hasSmsPermission(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECEIVE_SMS) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun requestSmsPermission(result: MethodChannel.Result) {
        if (hasSmsPermission()) {
            result.success(true)
            return
        }
        if (permissionResult != null) {
            result.error("PERMISSION_REQUEST_ACTIVE", "An SMS permission request is already active.", null)
            return
        }
        permissionResult = result
        ActivityCompat.requestPermissions(
            this,
            arrayOf(Manifest.permission.RECEIVE_SMS),
            permissionRequestCode
        )
    }

    @Deprecated("Deprecated in Android API; retained for Flutter permission result compatibility")
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == permissionRequestCode) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            permissionResult?.success(granted)
            permissionResult = null
        }
    }
}
