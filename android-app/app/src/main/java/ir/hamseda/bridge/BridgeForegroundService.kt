package ir.hamseda.bridge

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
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
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.CallLog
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
import java.util.concurrent.ConcurrentLinkedQueue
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
    private val reconnectRunnable = Runnable {
        if (shouldRun) connectSocket()
    }

    private var localHotspotServer: LocalHotspotServer? = null
    private var webSocket: WebSocket? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var isConnected = false
    private var shouldRun = true
    private var activeCallId: String? = null
    private var reconnectDelayMs = 4000L

    companion object {
        private const val CHANNEL_ID = "hamseda_bridge_channel"
        private const val NOTIF_ID = 101
        private val pendingEvents = ConcurrentLinkedQueue<Pair<String, JSONObject>>()

        @Volatile
        private var instance: BridgeForegroundService? = null

        fun isSocketConnected(): Boolean = instance?.isConnected == true

        fun requestSync(context: Context, limit: Int = 80) {
            val svc = instance
            val ws = svc?.webSocket
            if (svc != null && svc.isConnected && ws != null) {
                svc.syncContactsToServer(ws)
                svc.syncMessagesToServer(ws, limit)
                svc.syncCallsToServer(ws, 100)
            } else {
                startServiceCompat(context)
            }
        }

        fun requestSyncCalls(context: Context, limit: Int = 100) {
            val svc = instance
            val ws = svc?.webSocket
            if (svc != null && svc.isConnected && ws != null) {
                svc.syncCallsToServer(ws, limit)
            }
        }

        fun sendEvent(context: Context, event: String, payload: JSONObject) {
            val svc = instance
            val ws = svc?.webSocket
            if (svc != null && svc.isConnected && ws != null) {
                val frame = JSONObject().apply {
                    put("event", event)
                    put("payload", payload)
                }
                ws.send(frame.toString())
                svc.emitStatus(true, "رویداد ارسال شد: $event")
            } else {
                pendingEvents.offer(Pair(event, payload))
                startServiceCompat(context)
            }
        }

        private fun startServiceCompat(context: Context) {
            val intent = Intent(context, BridgeForegroundService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Exception) {
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        createNotificationChannel()
        acquireBackgroundLocks()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        shouldRun = true
        reconnectDelayMs = 4000L
        acquireBackgroundLocks()
        val notif = buildNotification("فعال در پس‌زمینه · در حال آماده سازی اتصال...")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notif)
        }
        connectSocket()
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (BridgeConfig.isActive(this)) {
            val restartIntent = Intent(applicationContext, BridgeForegroundService::class.java)
            val flags = PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
            val pendingIntent = PendingIntent.getService(applicationContext, 202, restartIntent, flags)
            val alarmManager = getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            alarmManager?.set(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,
                SystemClock.elapsedRealtime() + 1200L,
                pendingIntent
            )
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        shouldRun = false
        mainHandler.removeCallbacks(reconnectRunnable)
        syncExecutor.shutdownNow()
        webSocket?.close(1000, "Stopped")
        webSocket = null
        localHotspotServer?.stop()
        localHotspotServer = null
        releaseBackgroundLocks()
        isConnected = false
        instance = null
        emitStatus(false, "سرویس پل متوقف شد")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun acquireBackgroundLocks() {
        try {
            if (wakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
                wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HamSeda::BridgeWakeLock")?.apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld == false) {
                wakeLock?.acquire()
            }
        } catch (_: Exception) {
        }

        try {
            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                @Suppress("DEPRECATION")
                wifiLock = wm?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "HamSeda::WifiLock")?.apply {
                    setReferenceCounted(false)
                }
            }
            if (wifiLock?.isHeld == false) {
                wifiLock?.acquire()
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseBackgroundLocks() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
            }
        } catch (_: Exception) {
        }
        wakeLock = null

        try {
            if (wifiLock?.isHeld == true) {
                wifiLock?.release()
            }
        } catch (_: Exception) {
        }
        wifiLock = null
    }

    private fun connectSocket() {
        val code = BridgeConfig.getRoomCode(this)
        val name = BridgeConfig.getDeviceName(this)

        if (code.length != 6) {
            emitStatus(false, "کد اتصال ۶ رقمی وارد نشده است")
            return
        }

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
        val relay = "http://127.0.0.1:${LocalHotspotServer.DEFAULT_PORT}"

        webSocket?.cancel()

        val healthRequest = Request.Builder().url("$relay/api/health").get().build()
        client.newCall(healthRequest).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (!shouldRun) return
                isConnected = false
                updateNotification("خطا در سرویس محلی")
                emitStatus(false, "سرور محلی آماده نشد: ${e.message ?: "خطای اتصال"}")
                scheduleReconnect(5000L)
            }

            override fun onResponse(call: Call, response: Response) {
                val statusCode = response.code
                val bodyStr = try { response.body?.string() ?: "" } catch (_: Exception) { "" }
                response.close()

                if (!shouldRun) return

                if (statusCode != 200 || !bodyStr.contains("\"ok\":true")) {
                    isConnected = false
                    updateNotification("سرور محلی پاسخ معتبر نداد")
                    emitStatus(false, "سرور آفلاین محلی پاسخ نداد (کد $statusCode).")
                    scheduleReconnect(5000L)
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
                updateNotification("فعال در پس‌زمینه (وای‌فای / هات‌اسپات) · کد $code")
                emitStatus(true, "سرور آفلاین متصل شد (کد $code)")

                // Flush any SMS/Call events captured while reconnecting
                while (true) {
                    val queued = pendingEvents.poll() ?: break
                    val frame = JSONObject().apply {
                        put("event", queued.first)
                        put("payload", queued.second)
                    }
                    ws.send(frame.toString())
                }

                sendTelemetry(ws)
                syncContactsToServer(ws)
                syncMessagesToServer(ws, 80)
                syncCallsToServer(ws, 100)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                handleIncomingFrame(ws, text)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                isConnected = false
                emitStatus(false, "اتصال محلی بسته شد؛ تلاش مجدد...")
                scheduleReconnect()
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                isConnected = false
                val msg = "خطا در اتصال محلی: ${t.message ?: "قطع ارتباط"}"
                updateNotification("در حال راه‌اندازی مجدد...")
                emitStatus(false, msg)
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect(customDelayMs: Long? = null) {
        if (!shouldRun) return
        val delay = customDelayMs ?: reconnectDelayMs
        reconnectDelayMs = (reconnectDelayMs * 2).coerceAtMost(20000L)
        mainHandler.removeCallbacks(reconnectRunnable)
        mainHandler.postDelayed(reconnectRunnable, delay)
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

    private fun buildSubIdToSlotMap(): Map<Int, Int> {
        val map = HashMap<Int, Int>()
        for (info in getActiveSimInfos()) {
            map[info.subscriptionId] = (info.simSlotIndex + 1).coerceIn(1, 2)
        }
        return map
    }

    @SuppressLint("MissingPermission")
    private fun buildPhoneAccountIdToSlotMap(): Map<String, Int> {
        val map = HashMap<String, Int>()
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
            return map
        }
        try {
            val telecom = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return map
            val handles = telecom.callCapablePhoneAccounts
            val tm = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            val subMap = buildSubIdToSlotMap()
            handles.forEachIndexed { index, handle ->
                var slot: Int? = null
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && tm != null) {
                    try {
                        val subId = tm.getSubscriptionId(handle)
                        slot = subMap[subId]
                    } catch (_: Exception) {
                    }
                }
                if (slot == null) {
                    for ((subId, s) in subMap) {
                        if (handle.id == subId.toString() || handle.id.contains(subId.toString())) {
                            slot = s
                            break
                        }
                    }
                }
                map[handle.id] = slot ?: (index + 1).coerceIn(1, 2)
            }
        } catch (_: Exception) {
        }
        return map
    }

    private fun buildLocalContactsLookupMap(): Map<String, String> {
        val lookup = HashMap<String, String>()
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return lookup
        }
        try {
            contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                ),
                null,
                null,
                null
            )?.use { cursor ->
                val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (cursor.moveToNext()) {
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx)?.trim() else null
                    val rawNum = if (numIdx >= 0) cursor.getString(numIdx)?.trim() else null
                    if (name.isNullOrEmpty() || rawNum.isNullOrEmpty()) continue
                    val clean = rawNum.replace(Regex("[^\\d+]"), "")
                    if (clean.isEmpty()) continue
                    lookup.putIfAbsent(clean, name)
                    if (clean.length >= 9) {
                        lookup.putIfAbsent(clean.takeLast(9), name)
                    }
                }
            }
        } catch (_: Exception) {
        }
        return lookup
    }

    private fun resolveNameFast(lookup: Map<String, String>, number: String, cachedName: String? = null): String? {
        if (!cachedName.isNullOrBlank()) return cachedName.trim()
        val clean = number.replace(Regex("[^\\d+]"), "")
        if (clean.isEmpty()) return null
        return lookup[clean] ?: if (clean.length >= 9) lookup[clean.takeLast(9)] else null
    }

    private fun getSubscriptionIdForSlot(simSlot: Int): Int? {
        val subs = getActiveSimInfos()
        if (subs.isEmpty()) return null
        val targetIndex = (simSlot - 1).coerceIn(0, 1)
        val exact = subs.firstOrNull { it.simSlotIndex == targetIndex }
        return exact?.subscriptionId ?: subs.firstOrNull()?.subscriptionId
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
                val subSlotMap = buildSubIdToSlotMap()
                val contactLookup = buildLocalContactsLookupMap()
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
                        val simSlot = subSlotMap[subId]

                        val direction = if (
                            type == Telephony.Sms.MESSAGE_TYPE_SENT ||
                            type == Telephony.Sms.MESSAGE_TYPE_OUTBOX ||
                            type == Telephony.Sms.MESSAGE_TYPE_QUEUED
                        ) "outgoing" else "incoming"

                        val contactName = resolveNameFast(contactLookup, address)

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

    private fun syncCallsToServer(ws: WebSocket, limit: Int) {
        if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) {
            return
        }
        syncExecutor.execute {
            try {
                val isoFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val accountSlotMap = buildPhoneAccountIdToSlotMap()
                val contactLookup = buildLocalContactsLookupMap()
                val arr = JSONArray()

                contentResolver.query(
                    CallLog.Calls.CONTENT_URI,
                    arrayOf(
                        CallLog.Calls._ID,
                        CallLog.Calls.NUMBER,
                        CallLog.Calls.CACHED_NAME,
                        CallLog.Calls.TYPE,
                        CallLog.Calls.DATE,
                        CallLog.Calls.DURATION,
                        CallLog.Calls.PHONE_ACCOUNT_ID
                    ),
                    null,
                    null,
                    "${CallLog.Calls.DATE} DESC"
                )?.use { cursor ->
                    val idIdx = cursor.getColumnIndex(CallLog.Calls._ID)
                    val numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER)
                    val nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME)
                    val typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE)
                    val dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE)
                    val durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION)
                    val accIdx = cursor.getColumnIndex(CallLog.Calls.PHONE_ACCOUNT_ID)

                    var count = 0
                    while (cursor.moveToNext() && count < limit) {
                        val rowId = if (idIdx >= 0) cursor.getLong(idIdx) else count.toLong()
                        val rawNumber = if (numIdx >= 0) cursor.getString(numIdx)?.trim() else null
                        val number = rawNumber?.takeIf { it.isNotEmpty() } ?: "شماره ناشناس"
                        val cachedName = if (nameIdx >= 0) cursor.getString(nameIdx)?.trim() else null
                        val callType = if (typeIdx >= 0) cursor.getInt(typeIdx) else CallLog.Calls.INCOMING_TYPE
                        val dateMs = if (dateIdx >= 0) cursor.getLong(dateIdx) else System.currentTimeMillis()
                        val durationSec = if (durIdx >= 0) cursor.getInt(durIdx).coerceAtLeast(0) else 0
                        val accountId = if (accIdx >= 0) cursor.getString(accIdx) else null
                        val simSlot = if (!accountId.isNullOrBlank()) accountSlotMap[accountId] else null

                        val (direction, status) = when (callType) {
                            CallLog.Calls.OUTGOING_TYPE -> "outgoing" to "ended"
                            CallLog.Calls.MISSED_TYPE -> "missed" to "missed"
                            CallLog.Calls.REJECTED_TYPE -> "incoming" to "rejected"
                            CallLog.Calls.BLOCKED_TYPE -> "missed" to "rejected"
                            else -> "incoming" to "ended"
                        }

                        val contactName = resolveNameFast(contactLookup, number, cachedName)

                        arr.put(JSONObject().apply {
                            put("id", "android-call-$rowId")
                            put("number", number)
                            if (!contactName.isNullOrBlank()) put("contactName", contactName)
                            put("direction", direction)
                            put("status", status)
                            put("startedAt", isoFmt.format(Date(dateMs)))
                            put("durationSec", durationSec)
                            if (simSlot != null) put("simSlot", simSlot)
                        })
                        count += 1
                    }
                }

                val frame = JSONObject().apply {
                    put("event", "calls:bulk_sync")
                    put("payload", JSONObject().apply {
                        put("calls", arr)
                    })
                }
                ws.send(frame.toString())
                emitStatus(true, "همگام‌سازی ${arr.length()} تماس اخیر انجام شد")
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
                if (scope == "calls" || scope == "all") {
                    syncCallsToServer(ws, limit.coerceAtLeast(100))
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
            .setContentTitle("هم‌صدا در پس‌زمینه فعال است")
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
