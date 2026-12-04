package com.example.netfee_admin

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class PaymentSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val config = SmsForwarderStore.read(context)
        if (!config.optBoolean("enabled", false)) return

        val messages = try {
            Telephony.Sms.Intents.getMessagesFromIntent(intent)
        } catch (_: Exception) {
            emptyArray()
        }
        if (messages.isEmpty()) return

        val sender = messages.firstOrNull()?.originatingAddress?.trim().orEmpty()
        val body = messages.joinToString("") { it.messageBody.orEmpty() }.trim()
        if (sender.isEmpty() || body.isEmpty() || body.length > 1500) return

        // Never forward OTP, PIN, password, login or verification messages.
        val sensitive = Regex(
            """\b(otp|one[ -]?time password|verification code|login code|password|pin)\b|ওটিপি|পিন|পাসওয়ার্ড""",
            RegexOption.IGNORE_CASE
        )
        if (sensitive.containsMatchIn(body)) return

        // Allow-list entries may be a visible sender label (bKash), or
        // ProviderName:actualNumericSenderId for numeric SMS short codes.
        val allowed = config.optString("senders", "")
            .split(",", ";", "\n")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        var providerAlias = ""
        val matchedSender = allowed.any { entry ->
            val separator = entry.indexOf(':')
            if (separator > 0) {
                val provider = entry.substring(0, separator).trim()
                val senderPattern = entry.substring(separator + 1).trim()
                val matches = senderPattern.isNotEmpty() &&
                    sender.contains(senderPattern, ignoreCase = true)
                if (matches) providerAlias = provider
                matches
            } else {
                sender.contains(entry, ignoreCase = true)
            }
        }
        if (allowed.isNotEmpty() && !matchedSender) return

        val providerNotice = Regex(
            """b-?kash|nagad|rocket|dbbl""",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(sender) || Regex(
            """b-?kash|nagad|rocket|dbbl""",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body) || Regex(
            """b-?kash|nagad|rocket|dbbl""",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(providerAlias)
        val trx = Regex(
            """(?:TRX(?:ID)?|TXN(?:ID)?|TRANSACTION\s*ID)\s*[:#-]?\s*[A-Z0-9]{6,30}""",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body)
        val amount = Regex(
            """(?:BDT|TK\.?|৳)\s*[0-9,]+(?:\.[0-9]{1,2})?|[0-9,]+(?:\.[0-9]{1,2})?\s*(?:BDT|TK\.?|টাকা)""",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body)
        if (!providerNotice || !trx || !amount) return

        val forwardedSender = if (providerAlias.isNotEmpty()) {
            "$providerAlias:$sender"
        } else {
            sender
        }
        val dateFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        val receivedAt = dateFormat.format(
            Date(messages.firstOrNull()?.timestampMillis ?: System.currentTimeMillis())
        )
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$sender\n$body".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }

        val encryptedPayload = SmsForwarderStore.encryptPayload(
            context,
            org.json.JSONObject()
                .put("sender", forwardedSender)
                .put("message", body)
                .put("received_at", receivedAt)
                .toString()
        )
        val data = Data.Builder()
            .putString("encrypted_payload", encryptedPayload)
            .build()
        val request = OneTimeWorkRequestBuilder<PaymentSmsForwardWorker>()
            .setInputData(data)
            .setConstraints(
                Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            )
            .setBackoffCriteria(
                androidx.work.BackoffPolicy.EXPONENTIAL,
                30,
                TimeUnit.SECONDS
            )
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            "payment-sms-$digest",
            ExistingWorkPolicy.KEEP,
            request
        )
    }
}
