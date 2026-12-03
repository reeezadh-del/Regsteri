package ir.hamseda.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import org.json.JSONObject
import java.util.UUID

class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        if (!BridgeConfig.isActive(context)) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isEmpty()) return

        val sender = messages[0].originatingAddress ?: return
        val fullBody = messages.joinToString("") { it.messageBody ?: "" }
        if (fullBody.isBlank()) return

        val contactName = BridgeConfig.lookupContactName(context, sender)

        val payload = JSONObject().apply {
            put("id", UUID.randomUUID().toString())
            put("from", sender)
            put("body", fullBody)
            if (!contactName.isNullOrBlank()) {
                put("contactName", contactName)
            }
        }

        BridgeForegroundService.sendEvent(context, "sms:incoming", payload)
    }
}
