package ir.hamseda.bridge

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class BridgeForegroundService : Service() {

    private val client = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val mainHandler = Handler(Looper.getMainLooper())
    private var webSocket: WebSocket? = null
    private var isConnected = false
    private var shouldRun = true
    private var activeCallId: String? = null

    companion object {
        private const val CHANNEL_ID = "hamseda_bridge_channel"
        private const val NOTIF_ID = 101

        @Volatile
        private var instance: BridgeForegroundService? = null

        fun isSocketConnected(): Boolean = instance?.isConnected == true

        fun sendEvent(context: Context, event: String, payload: JSONObject) {
            val svc = instance
            if (svc != null && svc.isConnected && svc.webSocket != null) {
                val frame = JSONObject().apply {
                    put("event", event)
                    put("payload", payload)
                }
                svc.webSocket?.send(frame.toString())
                svc.emitStatus(true, "رویداد ارسال شد: $event")
            } else {
                // Start service if needed and queue warning
                val intent = Intent(context, BridgeForegroundService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        shouldRun = true
        val notif = buildNotification("در حال برقراری ارتباط با آیفون...")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notif)
        }
        connectSocket()
        return START_STICKY
    }

    override fun onDestroy() {
        shouldRun = false
        mainHandler.removeCallbacksAndMessages(null)
        webSocket?.close(1000, "Stopped")
        webSocket = null
        isConnected = false
        instance = null
        emitStatus(false, "سرویس پل متوقف شد")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun connectSocket() {
        val code = BridgeConfig.getRoomCode(this)
        val relay = BridgeConfig.getRelayUrl(this)
        val name = BridgeConfig.getDeviceName(this)

        if (code.length != 6 || relay.isEmpty()) {
            emitStatus(false, "کد اتصال ۶ رقمی وارد نشده است")
            return
        }

        webSocket?.cancel()
        val wsBase = relay.replaceFirst(Regex("^http", RegexOption.IGNORE_CASE), "ws")
        val encodedName = URLEncoder.encode(name, "UTF-8")
        val wsUrl = "$wsBase/ws?code=$code&role=android&name=$encodedName"

        val request = Request.Builder().url(wsUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                isConnected = true
                updateNotification("متصل به آیفون · کد $code")
                emitStatus(true, "اتصال زنده برقرار شد (کد $code)")
                sendTelemetry(ws)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                handleIncomingFrame(ws, text)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                isConnected = false
                emitStatus(false, "اتصال بسته شد؛ تلاش مجدد...")
                scheduleReconnect()
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                isConnected = false
                updateNotification("در حال تلاش برای اتصال مجدد...")
                emitStatus(false, "خطا در اتصال: ${t.message ?: "قطع شبکه"}")
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect() {
        if (!shouldRun) return
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({
            if (shouldRun) connectSocket()
        }, 4000)
    }

    private fun sendTelemetry(ws: WebSocket) {
        try {
            val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val battery = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
            val operator = tm.networkOperatorName ?: ""

            val payload = JSONObject().apply {
                put("name", BridgeConfig.getDeviceName(this@BridgeForegroundService))
                if (battery in 0..100) put("battery", battery)
                if (operator.isNotEmpty()) put("simOperator", operator)
            }
            ws.send(JSONObject().apply {
                put("event", "device:telemetry")
                put("payload", payload)
            }.toString())
        } catch (_: Exception) {
        }
    }

    private fun handleIncomingFrame(ws: WebSocket, text: String) {
        try {
            val root = JSONObject(text)
            val event = root.optString("event")
            if (event == "call:state") {
                val call = root.optJSONObject("payload") ?: return
                val status = call.optString("status")
                if (status == "ringing" || status == "active") {
                    activeCallId = call.optString("id")
                } else {
                    activeCallId = null
                }
                return
            }

            if (event != "command:queued") return
            val cmd = root.optJSONObject("payload") ?: return
            val cmdId = cmd.optString("id")
            val type = cmd.optString("type")
            val payload = cmd.optJSONObject("payload") ?: JSONObject()

            when (type) {
                "send_sms" -> {
                    val to = payload.optString("to")
                    val body = payload.optString("body")
                    val ok = dispatchCarrierSms(to, body)
                    ackCommand(ws, cmdId, if (ok) "acked" else "failed")
                    emitStatus(true, if (ok) "پیامک به $to ارسال شد" else "خطا در ارسال پیامک به $to")
                }
                "dial_call" -> {
                    val to = payload.optString("to")
                    val ok = dispatchCarrierCall(to)
                    ackCommand(ws, cmdId, if (ok) "acked" else "failed")
                    emitStatus(true, if (ok) "شماره‌گیری $to انجام شد" else "دسترسی تماس داده نشده است")
                }
                "end_call" -> {
                    endCarrierCall()
                    ackCommand(ws, cmdId, "acked")
                    emitStatus(true, "دستور پایان تماس اجرا شد")
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun dispatchCarrierSms(to: String, body: String): Boolean {
        if (to.isBlank() || body.isBlank()) return false
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        return try {
            val smsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            val parts = smsManager.divideMessage(body)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(to, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(to, null, body, null, null)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun dispatchCarrierCall(to: String): Boolean {
        if (to.isBlank()) return false
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        return try {
            val callIntent = Intent(Intent.ACTION_CALL, Uri.parse("tel:$to")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(callIntent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun endCarrierCall() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            if (ActivityCompat.checkSelfPermission(this, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED) {
                try {
                    val telecom = getSystemService(Context.TELECOM_SERVICE) as TelecomManager
                    @Suppress("DEPRECATION")
                    telecom.endCall()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun ackCommand(ws: WebSocket, cmdId: String, status: String) {
        val frame = JSONObject().apply {
            put("event", "command:ack")
            put("payload", JSONObject().apply {
                put("commandId", cmdId)
                put("status", status)
            })
        }
        ws.send(frame.toString())
    }

    private fun emitStatus(connected: Boolean, log: String) {
        val intent = Intent(BridgeConfig.ACTION_STATUS).apply {
            setPackage(packageName)
            putExtra(BridgeConfig.EXTRA_CONNECTED, connected)
            putExtra(BridgeConfig.EXTRA_LOG, log)
        }
        sendBroadcast(intent)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "سرویس پل هم‌صدا",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("هم‌صدا فعال است")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIF_ID, buildNotification(text))
    }
}
