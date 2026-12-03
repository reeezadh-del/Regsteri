package ir.hamseda.bridge

import android.Manifest
import android.annotation.SuppressLint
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
import android.provider.ContactsContract
import android.provider.Telephony
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BridgeForegroundService : Service() {

    private val client = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private val mainHandler = Handler(Looper.getMainLooper())
    private val syncExecutor = Executors.newSingleThreadExecutor()
    private var localHotspotServer: LocalHotspotServer? = null
    private var webSocket: WebSocket? = null
    private var isConnected = false
    private var shouldRun = true
    private var activeCallId: String? = null
    private var reconnectDelayMs = 4000L

    companion object {
        private const val CHANNEL_ID = "hamseda_bridge_channel"
        private const val NOTIF_ID = 101

        @Volatile
        private var instance: BridgeForegroundService? = null

        fun isSocketConnected(): Boolean = instance?.isConnected == true

        fun requestSync(context: Context, limit: Int = 80) {
            val svc = instance
            val ws = svc?.webSocket
            if (svc != null && svc.isConnected && ws != null) {
                svc.syncContactsToServer(ws)
                svc.syncMessagesToServer(ws, limit)
            } else {
                val intent = Intent(context, BridgeForegroundService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            }
        }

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
        reconnectDelayMs = 4000L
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
        syncExecutor.shutdownNow()
        webSocket?.close(1000, "Stopped")
        webSocket = null
        localHotspotServer?.stop()
        localHotspotServer = null
        isConnected = false
        instance = null
        emitStatus(false, "سرویس پل متوقف شد")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun connectSocket() {
        val code = BridgeConfig.getRoomCode(this)
        val hotspotMode = BridgeConfig.isHotspotMode(this)
        val name = BridgeConfig.getDeviceName(this)

        if (code.length != 6) {
            emitStatus(false, "کد اتصال ۶ رقمی وارد نشده است")
            return
        }

        val relay = if (hotspotMode) {
            val server = localHotspotServer ?: LocalHotspotServer(applicationContext).also {
                localHotspotServer = it
            }
            val started = server.start()
            if (!started) {
                emitStatus(false, "خطا در راه‌اندازی سرور آفلاین وای‌فای/هات‌اسپات روی پورت ${LocalHotspotServer.DEFAULT_PORT}")
                scheduleReconnect(5000L)
                return
            }
            val endpoints = LocalHotspotServer.getOfflineEndpoints()
            val primaryIp = endpoints.firstOrNull()?.ip ?: "192.168.43.1"
            emitStatus(false, "سرور آفلاین فعال است: http://$primaryIp:${LocalHotspotServer.DEFAULT_PORT}")
            "http://127.0.0.1:${LocalHotspotServer.DEFAULT_PORT}"
        } else {
            localHotspotServer?.stop()
            localHotspotServer = null
            val configured = BridgeConfig.getRelayUrl(this)
            if (configured.isEmpty() || BridgeConfig.isAiStudioProxyUrl(configured)) {
                emitStatus(false, "آدرس سرور رله عمومی وارد نشده است. آدرس پیش‌نمایش AI Studio به‌دلیل ورود گوگل کار نمی‌کند.")
                return
            }
            configured
        }

        webSocket?.cancel()

        // Preflight health check so 302 redirects / 404 errors give clear diagnostics instead of Sec-WebSocket-Accept failures
        val healthRequest = Request.Builder().url("$relay/api/health").get().build()
        client.newCall(healthRequest).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (!shouldRun) return
                isConnected = false
                updateNotification("خطا در دسترسی به سرور رله")
                emitStatus(false, "سرور رله در دسترس نیست: ${e.message ?: "خطای شبکه"}")
                scheduleReconnect(8000L)
            }

            override fun onResponse(call: Call, response: Response) {
                val statusCode = response.code
                val location = response.header("Location") ?: ""
                val bodyStr = try { response.body?.string() ?: "" } catch (_: Exception) { "" }
                response.close()

                if (!shouldRun) return

                if (statusCode in 300..399) {
                    isConnected = false
                    updateNotification("سرور رله نیاز به تغییر آدرس دارد")
                    val hint = if (location.contains("cookie_check") || location.contains("accounts.google")) {
                        "این آدرس پشت صفحه ورود گوگل قرار دارد (کد $statusCode) و برای اپ اندروید قابل استفاده نیست. آدرس سرور رله اختصاصی (Render، Railway یا IP لوکال) را وارد کنید."
                    } else {
                        "سرور رله ریدایرکت داد (کد $statusCode به $location). آدرس مستقیم سرور رله را وارد کنید."
                    }
                    emitStatus(false, hint)
                    return
                }

                if (statusCode != 200 || !bodyStr.contains("\"ok\":true")) {
                    isConnected = false
                    updateNotification("سرور رله پاسخ معتبر نداد")
                    emitStatus(false, "سرور رله پاسخ نداد (کد $statusCode). مطمئن شوید سرور Node.js هم‌صدا روی این آدرس اجرا شده است.")
                    scheduleReconnect(10000L)
                    return
                }

                openWebSocketConnection(relay, code, name)
            }
        })
    }

    private fun openWebSocketConnection(relay: String, code: String, name: String) {
        val wsBase = relay.replaceFirst(Regex("^http", RegexOption.IGNORE_CASE), "ws")
        val encodedName = URLEncoder.encode(name, "UTF-8")
        val wsUrl = "$wsBase/ws?code=$code&role=android&name=$encodedName"

        val request = Request.Builder().url(wsUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                isConnected = true
                reconnectDelayMs = 4000L
                updateNotification("متصل به آیفون · کد $code")
                emitStatus(true, "اتصال زنده برقرار شد (کد $code)")
                sendTelemetry(ws)
                syncContactsToServer(ws)
                syncMessagesToServer(ws, 80)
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
                val httpCode = response?.code
                val msg = when {
                    httpCode != null && httpCode in 300..399 ->
                        "سرور رله ریدایرکت داد (کد $httpCode) و اجازه اتصال WebSocket نداد."
                    t.message?.contains("Sec-WebSocket-Accept") == true ->
                        "سرور پاسخ WebSocket نداد (کد ${httpCode ?: "نامشخص"}). آدرس سرور رله را بررسی کنید."
                    else -> "خطا در اتصال: ${t.message ?: "قطع شبکه"}"
                }
                updateNotification("در حال تلاش برای اتصال مجدد...")
                emitStatus(false, msg)
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect(customDelayMs: Long? = null) {
        if (!shouldRun) return
        val delay = customDelayMs ?: reconnectDelayMs
        reconnectDelayMs = (reconnectDelayMs * 2).coerceAtMost(20000L)
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({
            if (shouldRun) connectSocket()
        }, delay)
    }

    @SuppressLint("MissingPermission")
    private fun getActiveSimInfos(): List<SubscriptionInfo> {
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            return emptyList()
        }
        return try {
            val subManager = getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            subManager?.activeSubscriptionInfoList ?: emptyList()
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun getSubscriptionIdForSlot(simSlot: Int): Int? {
        val subs = getActiveSimInfos()
        if (subs.isEmpty()) return null
        val targetIndex = (simSlot - 1).coerceIn(0, 1)
        val exact = subs.firstOrNull { it.simSlotIndex == targetIndex }
        return exact?.subscriptionId ?: subs.firstOrNull()?.subscriptionId
    }

    private fun getSlotForSubscriptionId(subId: Int): Int? {
        if (subId <= 0) return null
        val subs = getActiveSimInfos()
        val match = subs.firstOrNull { it.subscriptionId == subId } ?: return null
        return (match.simSlotIndex + 1).coerceIn(1, 2)
    }

    @SuppressLint("MissingPermission")
    private fun getPhoneAccountHandleForSlot(simSlot: Int): PhoneAccountHandle? {
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            return null
        }
        return try {
            val telecom = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return null
            val handles = telecom.callCapablePhoneAccounts
            if (handles.isEmpty()) return null

            val targetSubId = getSubscriptionIdForSlot(simSlot)
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager

            if (targetSubId != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && tm != null) {
                    val byApi = handles.firstOrNull { handle ->
                        try {
                            tm.getSubscriptionId(handle) == targetSubId
                        } catch (_: Exception) {
                            false
                        }
                    }
                    if (byApi != null) return byApi
                }
                val byId = handles.firstOrNull { handle ->
                    handle.id == targetSubId.toString() || handle.id.contains(targetSubId.toString())
                }
                if (byId != null) return byId
            }

            handles.getOrNull((simSlot - 1).coerceAtLeast(0)) ?: handles.firstOrNull()
        } catch (_: Exception) {
            null
        }
    }

    private fun sendTelemetry(ws: WebSocket) {
        try {
            val bm = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val battery = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
            val operator = tm.networkOperatorName ?: ""

            val simCardsArray = JSONArray()
            val subs = getActiveSimInfos().sortedBy { it.simSlotIndex }
            for (info in subs) {
                val slot = (info.simSlotIndex + 1).coerceIn(1, 2)
                val displayName = info.displayName?.toString()?.trim().orEmpty().ifEmpty { "سیم‌کارت $slot" }
                val carrierName = info.carrierName?.toString()?.trim().orEmpty().ifEmpty { displayName }
                simCardsArray.put(JSONObject().apply {
                    put("slot", slot)
                    put("displayName", displayName)
                    put("carrierName", carrierName)
                })
            }

            val payload = JSONObject().apply {
                put("name", BridgeConfig.getDeviceName(this@BridgeForegroundService))
                if (battery in 0..100) put("battery", battery)
                if (operator.isNotEmpty()) put("simOperator", operator)
                if (simCardsArray.length() > 0) put("simCards", simCardsArray)
            }
            ws.send(JSONObject().apply {
                put("event", "device:telemetry")
                put("payload", payload)
            }.toString())
        } catch (_: Exception) {
        }
    }

    private fun syncContactsToServer(ws: WebSocket) {
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return
        }
        syncExecutor.execute {
            try {
                val contactMap = LinkedHashMap<String, String>()
                contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    arrayOf(
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    ),
                    null,
                    null,
                    "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
                )?.use { cursor ->
                    val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                    val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                    while (cursor.moveToNext() && contactMap.size < 500) {
                        val name = if (nameIdx >= 0) cursor.getString(nameIdx)?.trim() else null
                        val rawNum = if (numIdx >= 0) cursor.getString(numIdx)?.trim() else null
                        if (name.isNullOrEmpty() || rawNum.isNullOrEmpty()) continue
                        val cleanNum = rawNum.replace(Regex("[^\\d+]"), "")
                        if (cleanNum.isEmpty()) continue
                        if (!contactMap.containsKey(cleanNum)) {
                            contactMap[cleanNum] = name
                        }
                    }
                }

                val arr = JSONArray()
                for ((number, name) in contactMap) {
                    arr.put(JSONObject().apply {
                        put("id", "android-contact-$number")
                        put("name", name)
                        put("number", number)
                    })
                }

                val frame = JSONObject().apply {
                    put("event", "contacts:bulk_sync")
                    put("payload", JSONObject().apply {
                        put("contacts", arr)
                    })
                }
                ws.send(frame.toString())
                emitStatus(true, "همگام‌سازی ${arr.length()} مخاطب انجام شد")
            } catch (_: Exception) {
            }
        }
    }

    private fun syncMessagesToServer(ws: WebSocket, limit: Int) {
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            return
        }
        syncExecutor.execute {
            try {
                val isoFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val arr = JSONArray()
                var hasMore = false

                contentResolver.query(
                    Telephony.Sms.CONTENT_URI,
                    arrayOf(
                        Telephony.Sms._ID,
                        Telephony.Sms.ADDRESS,
                        Telephony.Sms.BODY,
                        Telephony.Sms.DATE,
                        Telephony.Sms.TYPE,
                        Telephony.Sms.READ,
                        Telephony.Sms.SUBSCRIPTION_ID
                    ),
                    null,
                    null,
                    "${Telephony.Sms.DATE} DESC"
                )?.use { cursor ->
                    val idIdx = cursor.getColumnIndex(Telephony.Sms._ID)
                    val addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
                    val bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY)
                    val dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE)
                    val typeIdx = cursor.getColumnIndex(Telephony.Sms.TYPE)
                    val readIdx = cursor.getColumnIndex(Telephony.Sms.READ)
                    val subIdx = cursor.getColumnIndex(Telephony.Sms.SUBSCRIPTION_ID)

                    var count = 0
                    while (cursor.moveToNext()) {
                        if (count >= limit) {
                            hasMore = true
                            break
                        }
                        val rowId = if (idIdx >= 0) cursor.getLong(idIdx) else count.toLong()
                        val address = if (addrIdx >= 0) cursor.getString(addrIdx)?.trim() else null
                        val body = if (bodyIdx >= 0) cursor.getString(bodyIdx)?.trim() else null
                        if (address.isNullOrEmpty() || body.isNullOrEmpty()) continue

                        val dateMs = if (dateIdx >= 0) cursor.getLong(dateIdx) else System.currentTimeMillis()
                        val type = if (typeIdx >= 0) cursor.getInt(typeIdx) else Telephony.Sms.MESSAGE_TYPE_INBOX
                        val isRead = if (readIdx >= 0) cursor.getInt(readIdx) == 1 else true
                        val subId = if (subIdx >= 0) cursor.getInt(subIdx) else -1
                        val simSlot = getSlotForSubscriptionId(subId)

                        val direction = if (
                            type == Telephony.Sms.MESSAGE_TYPE_SENT ||
                            type == Telephony.Sms.MESSAGE_TYPE_OUTBOX ||
                            type == Telephony.Sms.MESSAGE_TYPE_QUEUED
                        ) "outgoing" else "incoming"

                        val contactName = BridgeConfig.lookupContactName(this, address)

                        arr.put(JSONObject().apply {
                            put("id", "android-sms-$rowId")
                            put("threadNumber", address)
                            put("body", body)
                            put("direction", direction)
                            put("timestamp", isoFmt.format(Date(dateMs)))
                            put("read", isRead)
                            if (!contactName.isNullOrBlank()) put("contactName", contactName)
                            if (simSlot != null) put("simSlot", simSlot)
                        })
                        count += 1
                    }
                }

                val frame = JSONObject().apply {
                    put("event", "sms:bulk_sync")
                    put("payload", JSONObject().apply {
                        put("messages", arr)
                        put("hasMore", hasMore)
                    })
                }
                ws.send(frame.toString())
                emitStatus(true, "بارگذاری ${arr.length()} پیامک انجام شد")
            } catch (_: Exception) {
            }
        }
    }

    private fun handleIncomingFrame(ws: WebSocket, text: String) {
        try {
            val root = JSONObject(text)
            val event = root.optString("event")

            if (event == "sync:pull") {
                val payload = root.optJSONObject("payload") ?: JSONObject()
                val scope = payload.optString("scope", "all")
                val limit = payload.optInt("limit", 80).coerceIn(20, 400)
                if (scope == "contacts" || scope == "all") {
                    syncContactsToServer(ws)
                }
                if (scope == "messages" || scope == "all") {
                    syncMessagesToServer(ws, limit)
                }
                return
            }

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
            val simSlot = payload.optInt("simSlot", 1).coerceIn(1, 2)

            when (type) {
                "send_sms" -> {
                    val to = payload.optString("to")
                    val body = payload.optString("body")
                    val ok = dispatchCarrierSms(to, body, simSlot)
                    ackCommand(ws, cmdId, if (ok) "acked" else "failed")
                    emitStatus(true, if (ok) "پیامک به $to (سیم $simSlot) ارسال شد" else "خطا در ارسال پیامک به $to")
                }
                "dial_call" -> {
                    val to = payload.optString("to")
                    val ok = dispatchCarrierCall(to, simSlot, ws)
                    ackCommand(ws, cmdId, if (ok) "acked" else "failed")
                    emitStatus(true, if (ok) "شماره‌گیری $to روی سیم $simSlot انجام شد" else "دسترسی تماس داده نشده است")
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

    private fun dispatchCarrierSms(to: String, body: String, simSlot: Int): Boolean {
        if (to.isBlank() || body.isBlank()) return false
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        return try {
            val subId = getSubscriptionIdForSlot(simSlot)
            val smsManager = if (subId != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    getSystemService(SmsManager::class.java).createForSubscriptionId(subId)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getSmsManagerForSubscriptionId(subId)
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    getSystemService(SmsManager::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }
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

    @SuppressLint("MissingPermission")
    private fun dispatchCarrierCall(to: String, simSlot: Int, ws: WebSocket): Boolean {
        if (to.isBlank()) return false
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        val isUssd = to.contains("*") || to.contains("#")
        if (isUssd && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val baseTm = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
                val subId = getSubscriptionIdForSlot(simSlot)
                val subTm = if (subId != null) baseTm.createForSubscriptionId(subId) else baseTm

                subTm.sendUssdRequest(to, object : TelephonyManager.UssdResponseCallback() {
                    override fun onReceiveUssdResponse(
                        telephonyManager: TelephonyManager,
                        request: String,
                        response: CharSequence
                    ) {
                        val resStr = response.toString()
                        sendUssdResult(ws, to, simSlot, resStr, true)
                        emitStatus(true, "پاسخ USSD ($to): $resStr")
                    }

                    override fun onReceiveUssdResponseFailed(
                        telephonyManager: TelephonyManager,
                        request: String,
                        failureCode: Int
                    ) {
                        // Fallback to native ACTION_CALL (supports MMI codes like *#06# and some dual-SIM ROMs)
                        val launched = launchActionCallIntent(to, simSlot)
                        val msg = if (launched) {
                            "کد دستوری روی سیم $simSlot در گوشی اندروید اجرا شد (پاسخ متنی اپراتور در برخی دستگاه‌ها روی صفحه اندروید نمایش داده می‌شود)."
                        } else {
                            "اجرای کد دستوری ناموفق بود (کد خطا: $failureCode)"
                        }
                        sendUssdResult(ws, to, simSlot, msg, launched)
                    }
                }, mainHandler)
                return true
            } catch (_: Exception) {
                return launchActionCallIntent(to, simSlot)
            }
        }
        return launchActionCallIntent(to, simSlot)
    }

    private fun launchActionCallIntent(to: String, simSlot: Int): Boolean {
        return try {
            val telUri = Uri.fromParts("tel", to, null)
            val callIntent = Intent(Intent.ACTION_CALL, telUri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                getPhoneAccountHandleForSlot(simSlot)?.let { handle ->
                    putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                }
            }
            startActivity(callIntent)
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun sendUssdResult(ws: WebSocket, code: String, simSlot: Int, message: String, success: Boolean) {
        try {
            val frame = JSONObject().apply {
                put("event", "ussd:result")
                put("payload", JSONObject().apply {
                    put("id", UUID.randomUUID().toString())
                    put("code", code)
                    put("simSlot", simSlot)
                    put("message", message)
                    put("success", success)
                })
            }
            ws.send(frame.toString())
        } catch (_: Exception) {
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
