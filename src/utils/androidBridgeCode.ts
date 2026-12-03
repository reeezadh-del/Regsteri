export function getMacroDroidGuide(origin: string, code: string, token: string) {
  return {
    smsWebhookUrl: `${origin}/api/webhook/${code}/sms`,
    callWebhookUrl: `${origin}/api/webhook/${code}/call`,
    commandsPollUrl: `${origin}/api/webhook/${code}/commands?autoAck=true`,
    smsJsonBody: JSON.stringify(
      {
        token,
        from: '{sms_number}',
        contactName: '{sms_name}',
        body: '{sms_message}',
      },
      null,
      2
    ),
    callRingingJsonBody: JSON.stringify(
      {
        token,
        from: '{call_number}',
        contactName: '{call_name}',
        state: 'ringing',
      },
      null,
      2
    ),
  };
}

export function getKotlinBridgeFiles(origin: string, code: string, token: string) {
  const wsUrl = origin.replace(/^http/, 'ws') + `/ws?code=${code}&role=android&name=AndroidHost`;

  const manifestXml = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="ir.hamseda.bridge">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.RECEIVE_SMS" />
    <uses-permission android:name="android.permission.READ_SMS" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.READ_PHONE_STATE" />
    <uses-permission android:name="android.permission.READ_CALL_LOG" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.ANSWER_PHONE_CALLS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />

    <application android:label="HamSeda Bridge">
        <receiver android:name=".SmsReceiver" android:exported="true"
            android:permission="android.permission.BROADCAST_SMS">
            <intent-filter android:priority="999">
                <action android:name="android.provider.Telephony.SMS_RECEIVED" />
            </intent-filter>
        </receiver>

        <receiver android:name=".CallStateReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.PHONE_STATE" />
            </intent-filter>
        </receiver>

        <service android:name=".BridgeService"
            android:foregroundServiceType="dataSync"
            android:exported="false" />
    </application>
</manifest>`;

  const smsReceiverKt = `package ir.hamseda.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class SmsReceiver : BroadcastReceiver() {
    private val client = OkHttpClient()

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isEmpty()) return

        val sender = messages[0].originatingAddress ?: return
        val fullBody = messages.joinToString("") { it.messageBody ?: "" }

        val json = JSONObject().apply {
            put("token", "${token}")
            put("from", sender)
            put("body", fullBody)
        }

        val req = Request.Builder()
            .url("${origin}/api/webhook/${code}/sms")
            .post(json.toString().toRequestBody("application/json".toMediaType()))
            .build()

        client.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) { response.close() }
        })
    }
}`;

  const bridgeServiceKt = `package ir.hamseda.bridge

import android.app.Service
import android.content.Intent
import android.net.Uri
import android.os.IBinder
import android.telephony.SmsManager
import okhttp3.*
import org.json.JSONObject

class BridgeService : Service() {
    private val client = OkHttpClient()
    private var webSocket: WebSocket? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        connectWebSocket()
        return START_STICKY
    }

    private fun connectWebSocket() {
        val request = Request.Builder().url("${wsUrl}").build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                if (msg.optString("event") != "command:queued") return
                val cmd = msg.getJSONObject("payload")
                val cmdId = cmd.getString("id")
                val payload = cmd.getJSONObject("payload")

                when (cmd.getString("type")) {
                    "send_sms" -> {
                        val to = payload.getString("to")
                        val body = payload.getString("body")
                        SmsManager.getDefault().sendTextMessage(to, null, body, null, null)
                        ackCommand(ws, cmdId, "acked")
                    }
                    "dial_call" -> {
                        val to = payload.getString("to")
                        val callIntent = Intent(Intent.ACTION_CALL, Uri.parse("tel:$to"))
                        callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(callIntent)
                        ackCommand(ws, cmdId, "acked")
                    }
                }
            }
        })
    }

    private fun ackCommand(ws: WebSocket, cmdId: String, status: String) {
        val ack = JSONObject().apply {
            put("event", "command:ack")
            put("payload", JSONObject().apply {
                put("commandId", cmdId)
                put("status", status)
            })
        }
        ws.send(ack.toString())
    }

    override fun onBind(intent: Intent?): IBinder? = null
}`;

  const callReceiverKt = `package ir.hamseda.bridge

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.TelephonyManager
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class CallStateReceiver : BroadcastReceiver() {
    private val client = OkHttpClient()

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) ?: return

        val mappedState = when (stateStr) {
            TelephonyManager.EXTRA_STATE_RINGING -> "ringing"
            TelephonyManager.EXTRA_STATE_OFFHOOK -> "active"
            else -> "ended"
        }

        val json = JSONObject().apply {
            put("token", "${token}")
            put("from", number)
            put("state", mappedState)
        }

        val req = Request.Builder()
            .url("${origin}/api/webhook/${code}/call")
            .post(json.toString().toRequestBody("application/json".toMediaType()))
            .build()

        client.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) { response.close() }
        })
    }
}`;

  return {manifestXml, smsReceiverKt, bridgeServiceKt, callReceiverKt};
}
