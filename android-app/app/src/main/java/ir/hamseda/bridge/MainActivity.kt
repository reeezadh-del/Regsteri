package ir.hamseda.bridge

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var codeInput: EditText
    private lateinit var relayInput: EditText
    private lateinit var deviceNameInput: EditText
    private lateinit var modeHotspotButton: Button
    private lateinit var modeOnlineButton: Button
    private lateinit var onlineRelayGroup: LinearLayout
    private lateinit var hotspotInfoCard: LinearLayout
    private lateinit var hotspotTransportText: TextView
    private lateinit var hotspotQrImage: ImageView
    private lateinit var hotspotUrlText: TextView
    private lateinit var refreshHotspotButton: Button
    private lateinit var copyHotspotButton: Button
    private lateinit var switchEndpointButton: Button
    private lateinit var openConnectivitySettingsButton: Button
    private lateinit var toggleButton: Button
    private lateinit var testRelayButton: Button
    private lateinit var syncNowButton: Button
    private lateinit var statusText: TextView
    private lateinit var logText: TextView

    private var hotspotMode = true
    private var selectedEndpointIndex = 0

    private val testClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        startBridgeService()
    }

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val connected = intent.getBooleanExtra(BridgeConfig.EXTRA_CONNECTED, false)
            val log = intent.getStringExtra(BridgeConfig.EXTRA_LOG) ?: ""
            updateUiStatus(connected, log)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        codeInput = findViewById(R.id.input_room_code)
        relayInput = findViewById(R.id.input_relay_url)
        deviceNameInput = findViewById(R.id.input_device_name)
        modeHotspotButton = findViewById(R.id.btn_mode_hotspot)
        modeOnlineButton = findViewById(R.id.btn_mode_online)
        onlineRelayGroup = findViewById(R.id.group_online_relay)
        hotspotInfoCard = findViewById(R.id.card_hotspot_info)
        hotspotTransportText = findViewById(R.id.txt_hotspot_transport)
        hotspotQrImage = findViewById(R.id.img_hotspot_qr)
        hotspotUrlText = findViewById(R.id.txt_hotspot_url)
        refreshHotspotButton = findViewById(R.id.btn_refresh_hotspot)
        copyHotspotButton = findViewById(R.id.btn_copy_hotspot)
        switchEndpointButton = findViewById(R.id.btn_switch_endpoint)
        openConnectivitySettingsButton = findViewById(R.id.btn_open_connectivity_settings)
        toggleButton = findViewById(R.id.btn_toggle_bridge)
        testRelayButton = findViewById(R.id.btn_test_relay)
        syncNowButton = findViewById(R.id.btn_sync_now)
        statusText = findViewById(R.id.txt_status)
        logText = findViewById(R.id.txt_logs)

        codeInput.setText(BridgeConfig.getRoomCode(this))
        relayInput.setText(BridgeConfig.getRelayUrl(this))
        deviceNameInput.setText(BridgeConfig.getDeviceName(this))
        hotspotMode = BridgeConfig.isHotspotMode(this)

        applyModeUi()
        refreshButtonState()

        codeInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                if (hotspotMode) updateHotspotPanel()
            }
        })

        modeHotspotButton.setOnClickListener {
            hotspotMode = true
            BridgeConfig.setHotspotMode(this, true)
            applyModeUi()
            if (BridgeConfig.isActive(this)) {
                stopBridgeService()
            }
        }

        modeOnlineButton.setOnClickListener {
            hotspotMode = false
            BridgeConfig.setHotspotMode(this, false)
            applyModeUi()
            if (BridgeConfig.isActive(this)) {
                stopBridgeService()
            }
        }

        refreshHotspotButton.setOnClickListener {
            updateHotspotPanel()
            appendLog("آدرس وای‌فای و هات‌اسپات به‌روزرسانی شد.")
        }

        switchEndpointButton.setOnClickListener {
            val endpoints = LocalHotspotServer.getOfflineEndpoints()
            if (endpoints.size > 1) {
                selectedEndpointIndex = (selectedEndpointIndex + 1) % endpoints.size
                updateHotspotPanel()
            }
        }

        openConnectivitySettingsButton.setOnClickListener {
            openWifiOrHotspotSettings()
        }

        copyHotspotButton.setOnClickListener {
            val url = buildHotspotPairingUrl()
            val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newPlainText("HamSeda Offline URL", url))
            appendLog("لینک اتصال آفلاین آیفون کپی شد: $url")
        }

        testRelayButton.setOnClickListener {
            testRelayServer()
        }

        syncNowButton.setOnClickListener {
            if (!BridgeForegroundService.isSocketConnected()) {
                statusText.text = "ابتدا پل را متصل کنید، سپس همگام‌سازی را بزنید."
            } else {
                BridgeForegroundService.requestSync(this, 100)
                appendLog("درخواست همگام‌سازی مخاطبین و پیامک‌ها ارسال شد...")
            }
        }

        toggleButton.setOnClickListener {
            if (BridgeConfig.isActive(this)) {
                stopBridgeService()
            } else {
                if (!hotspotMode) {
                    applyParsedPairingLinkIfPresent()
                }
                val code = codeInput.text.toString().trim()
                val relay = relayInput.text.toString().trim().trimEnd('/')
                val name = deviceNameInput.text.toString().trim().ifEmpty { "گوشی اندروید" }

                if (!Regex("^\\d{6}$").matches(code)) {
                    statusText.text = "کد اتصال باید دقیقاً ۶ رقم باشد."
                    return@setOnClickListener
                }

                if (!hotspotMode) {
                    if (!relay.startsWith("http://", ignoreCase = true) && !relay.startsWith("https://", ignoreCase = true)) {
                        statusText.text = "آدرس سرور رله را وارد کنید (یا حالت آفلاین وای‌فای/هات‌اسپات را انتخاب کنید)."
                        return@setOnClickListener
                    }
                    if (BridgeConfig.isAiStudioProxyUrl(relay)) {
                        statusText.text = "آدرس پیش‌نمایش AI Studio (ais-pre / ais-dev) به‌دلیل قفل ورود گوگل روی اندروید کار نمی‌کند."
                        appendLog("برای کار بدون سرور خارجی، «آفلاین (وای‌فای / هات‌اسپات)» را انتخاب کنید.")
                        return@setOnClickListener
                    }
                }

                BridgeConfig.setHotspotMode(this, hotspotMode)
                BridgeConfig.save(this, code, relay, name, true)
                if (hotspotMode) {
                    updateHotspotPanel()
                }
                requestPermissionsAndStart()
            }
        }
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            statusReceiver,
            IntentFilter(BridgeConfig.ACTION_STATUS),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        if (hotspotMode) {
            updateHotspotPanel()
        }
        refreshButtonState()
    }

    override fun onStop() {
        unregisterReceiver(statusReceiver)
        super.onStop()
    }

    private fun openWifiOrHotspotSettings() {
        val candidates = listOf(
            Intent("android.settings.TETHER_SETTINGS"),
            Intent(Settings.ACTION_WIFI_SETTINGS),
            Intent(Settings.ACTION_WIRELESS_SETTINGS),
            Intent(Settings.ACTION_SETTINGS)
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                return
            } catch (_: Exception) {
            }
        }
    }

    private fun applyModeUi() {
        val activeBg = Color.parseColor("#6D38FF")
        val inactiveBg = Color.parseColor("#E5E5EA")
        val activeText = Color.WHITE
        val inactiveText = Color.parseColor("#1C1C1E")

        if (hotspotMode) {
            modeHotspotButton.backgroundTintList = ColorStateList.valueOf(activeBg)
            modeHotspotButton.setTextColor(activeText)
            modeOnlineButton.backgroundTintList = ColorStateList.valueOf(inactiveBg)
            modeOnlineButton.setTextColor(inactiveText)
            onlineRelayGroup.visibility = View.GONE
            hotspotInfoCard.visibility = View.VISIBLE
            updateHotspotPanel()
        } else {
            modeOnlineButton.backgroundTintList = ColorStateList.valueOf(activeBg)
            modeOnlineButton.setTextColor(activeText)
            modeHotspotButton.backgroundTintList = ColorStateList.valueOf(inactiveBg)
            modeHotspotButton.setTextColor(inactiveText)
            onlineRelayGroup.visibility = View.VISIBLE
            hotspotInfoCard.visibility = View.GONE
        }
        refreshButtonState()
    }

    private fun getActiveOfflineEndpoint(): LocalHotspotServer.OfflineEndpoint? {
        val endpoints = LocalHotspotServer.getOfflineEndpoints()
        if (endpoints.isEmpty()) return null
        if (selectedEndpointIndex >= endpoints.size) {
            selectedEndpointIndex = 0
        }
        return endpoints[selectedEndpointIndex]
    }

    private fun buildHotspotPairingUrl(): String {
        val code = codeInput.text.toString().trim().takeIf { Regex("^\\d{6}$").matches(it) }
            ?: BridgeConfig.getRoomCode(this)
        val endpoint = getActiveOfflineEndpoint()
        val ip = endpoint?.ip ?: "192.168.43.1"
        return "http://$ip:${LocalHotspotServer.DEFAULT_PORT}/?code=$code&role=iphone"
    }

    private fun updateHotspotPanel() {
        val endpoints = LocalHotspotServer.getOfflineEndpoints()
        val activeEndpoint = getActiveOfflineEndpoint()
        val url = buildHotspotPairingUrl()

        switchEndpointButton.visibility = if (endpoints.size > 1) View.VISIBLE else View.GONE

        hotspotTransportText.text = if (activeEndpoint != null) {
            "مسیر فعال: ${activeEndpoint.label} (${activeEndpoint.ip})"
        } else {
            "هات‌اسپات یا شبکه وای‌فای محلی هنوز شناسایی نشد"
        }

        hotspotUrlText.text = if (endpoints.isEmpty()) {
            "$url\n(پس از روشن کردن هات‌اسپات یا اتصال به وای‌فای، «به‌روزرسانی IP» را بزنید)"
        } else if (endpoints.size > 1) {
            "$url\n(مسیرهای شناسایی‌شده: ${endpoints.joinToString(" | ") { "${it.label}: ${it.ip}" }})"
        } else {
            url
        }
        renderQrCode(url)
    }

    private fun renderQrCode(content: String) {
        try {
            val size = 420
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, size, size)
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565)
            for (x in 0 until size) {
                for (y in 0 until size) {
                    bitmap.setPixel(x, y, if (matrix.get(x, y)) Color.BLACK else Color.WHITE)
                }
            }
            hotspotQrImage.setImageBitmap(bitmap)
        } catch (_: Exception) {
        }
    }

    private fun applyParsedPairingLinkIfPresent() {
        val fromRelay = BridgeConfig.parsePairingUrl(relayInput.text.toString())
        if (fromRelay.first != null) codeInput.setText(fromRelay.first)
        if (fromRelay.second != null) relayInput.setText(fromRelay.second)

        val fromCode = BridgeConfig.parsePairingUrl(codeInput.text.toString())
        if (fromCode.first != null) codeInput.setText(fromCode.first)
        if (fromCode.second != null) relayInput.setText(fromCode.second)
    }

    private fun testRelayServer() {
        applyParsedPairingLinkIfPresent()
        val relay = relayInput.text.toString().trim().trimEnd('/')
        if (!relay.startsWith("http://", ignoreCase = true) && !relay.startsWith("https://", ignoreCase = true)) {
            statusText.text = "ابتدا آدرس معتبر سرور رله را وارد کنید."
            return
        }
        if (BridgeConfig.isAiStudioProxyUrl(relay)) {
            statusText.text = "آدرس AI Studio برای اپ موبایل قابل اتصال نیست"
            appendLog("آدرس‌های ais-pre و ais-dev نیاز به کوکی مرورگر گوگل دارند. از «آفلاین (وای‌فای / هات‌اسپات)» استفاده کنید.")
            return
        }

        statusText.text = "در حال تست سرور رله..."
        val req = Request.Builder().url("$relay/api/health").get().build()
        testClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    statusText.text = "خطا در اتصال به سرور رله"
                    appendLog("تست ناموفق: ${e.message ?: "پاسخی دریافت نشد"}")
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val code = response.code
                val body = try { response.body?.string() ?: "" } catch (_: Exception) { "" }
                response.close()
                runOnUiThread {
                    when {
                        code == 200 && body.contains("\"ok\":true") -> {
                            statusText.text = "سرور رله سالم و آماده اتصال است"
                            appendLog("تست موفق (200 OK) · می‌توانید پل را شروع کنید.")
                        }
                        code in 300..399 -> {
                            statusText.text = "سرور ریدایرکت شد (کد $code)"
                            appendLog("این آدرس مستقیم به سرور هم‌صدا وصل نیست.")
                        }
                        else -> {
                            statusText.text = "پاسخ نامعتبر از سرور (کد $code)"
                            appendLog("مسیر /api/health روی این سرور فعال نیست.")
                        }
                    }
                }
            }
        })
    }

    private fun requestPermissionsAndStart() {
        val required = mutableListOf(
            Manifest.permission.RECEIVE_SMS,
            Manifest.permission.READ_SMS,
            Manifest.permission.SEND_SMS,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_CONTACTS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            required.add(Manifest.permission.ANSWER_PHONE_CALLS)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            required.add(Manifest.permission.POST_NOTIFICATIONS)
        }

        val missing = required.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            startBridgeService()
        } else {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun startBridgeService() {
        BridgeConfig.setActive(this, true)
        val intent = Intent(this, BridgeForegroundService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
        refreshButtonState()
    }

    private fun stopBridgeService() {
        BridgeConfig.setActive(this, false)
        stopService(Intent(this, BridgeForegroundService::class.java))
        refreshButtonState()
        updateUiStatus(false, "سرویس انتقال تماس و پیامک متوقف شد.")
    }

    private fun refreshButtonState() {
        val active = BridgeConfig.isActive(this)
        val connected = BridgeForegroundService.isSocketConnected()
        toggleButton.text = if (active) "توقف پل هم‌صدا" else "شروع انتقال به آیفون"
        statusText.text = when {
            !active && hotspotMode -> "حالت آفلاین (وای‌فای و هات‌اسپات) آماده است — روی شروع بزنید و کد QR را با آیفون اسکن کنید"
            !active -> "آماده اتصال — کد ۶ رقمی آیفون و آدرس سرور رله را وارد کنید"
            connected && hotspotMode -> "متصل در حالت آفلاین (وای‌فای / هات‌اسپات) — آیفون می‌تواند متصل شود"
            connected -> "متصل به آیفون — انتقال خودکار تماس و پیامک فعال است"
            else -> "در حال راه‌اندازی اتصال..."
        }
    }

    private fun appendLog(log: String) {
        if (log.isBlank()) return
        val newLine = "• $log"
        val existingLines = logText.text.toString().lines().filter { it.isNotBlank() }
        if (existingLines.firstOrNull() == newLine) return
        val lines = (listOf(newLine) + existingLines).take(8)
        logText.text = lines.joinToString("\n")
    }

    private fun updateUiStatus(connected: Boolean, log: String) {
        val active = BridgeConfig.isActive(this)
        statusText.text = when {
            !active -> "متوقف شده"
            connected && hotspotMode -> "متصل در حالت آفلاین (وای‌فای / هات‌اسپات)"
            connected -> "متصل به آیفون — پل فعال است"
            else -> "در حال برقراری اتصال..."
        }
        appendLog(log)
        if (hotspotMode) {
            updateHotspotPanel()
        }
        refreshButtonState()
    }
}
