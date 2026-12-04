package ir.hamseda.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.util.UUID

class CallStateReceiver : BroadcastReceiver() {

    companion object {
        private var currentCallId: String? = null
        private var lastNumber: String? = null
        private var lastState: String? = null
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        if (!BridgeConfig.isActive(context)) return

        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        @Suppress("DEPRECATION")
        val incomingNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)

        if (!incomingNumber.isNullOrBlank()) {
            lastNumber = incomingNumber
        }

        when (stateStr) {
            TelephonyManager.EXTRA_STATE_RINGING -> {
                val number = lastNumber ?: return
                if (lastState == stateStr && currentCallId != null) return
                lastState = stateStr
                val callId = UUID.randomUUID().toString()
                currentCallId = callId
                val contactName = BridgeConfig.lookupContactName(context, number)
                val payload = JSONObject().apply {
                    put("id", callId)
                    put("from", number)
                    if (!contactName.isNullOrBlank()) put("contactName", contactName)
                }
                BridgeForegroundService.sendEvent(context, "call:incoming", payload)
            }
            TelephonyManager.EXTRA_STATE_OFFHOOK -> {
                if (lastState == stateStr) return
                lastState = stateStr
                val callId = currentCallId ?: return
                BridgeForegroundService.sendEvent(context, "call:answer", JSONObject().apply {
                    put("callId", callId)
                })
            }
            TelephonyManager.EXTRA_STATE_IDLE -> {
                val prev = lastState
                lastState = stateStr
                val callId = currentCallId
                if (callId != null) {
                    val reason = if (prev == TelephonyManager.EXTRA_STATE_RINGING) "missed" else "ended"
                    BridgeForegroundService.sendEvent(context, "call:end", JSONObject().apply {
                        put("callId", callId)
                        put("reason", reason)
                    })
                }
                currentCallId = null
                lastNumber = null
                // Refresh Android CallLog to iPhone shortly after call ends
                Handler(Looper.getMainLooper()).postDelayed({
                    if (BridgeConfig.isActive(context)) {
                        BridgeForegroundService.requestSyncCalls(context)
                    }
                }, 1500L)
            }
        }
    }
}
