package ir.hamseda.bridge

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter

class MainActivity : AppCompatActivity() {

    private lateinit var codeInput: EditText
    private lateinit var deviceNameInput: EditText
    private lateinit var hotspotTransportText: TextView
    private lateinit var hotspotQrImage: ImageView
    private lateinit var hotspotUrlText: TextView
    private lateinit var refreshHotspotButton: Button
    private lateinit var copyHotspotButton: Button
    private lateinit var switchEndpointButton: Button
    private lateinit var openConnectivitySettingsButton: Button
    private lateinit var toggleButton: Button
    private lateinit var syncNowButton: Button
    private lateinit var batteryOptButton: Button
    private lateinit var statusText: TextView
    private lateinit var logText: TextView

    private var selectedEndpointIndex = 0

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
        deviceNameInput = findViewById(R.id.input_device_name)
        hotspotTransportText = findViewById(R.id.txt_hotspot_transport)
        hotspotQrImage = findViewById(R.id.img_hotspot_qr)
        hotspotUrlText = findViewById(R.id.txt_hotspot_url)
        refreshHotspotButton = findViewById(R.id.btn_refresh_hotspot)
        copyHotspotButton = findViewById(R.id.btn_copy_hotspot)
        switchEndpointButton = findViewById(R.id.btn_switch_endpoint)
        openConnectivitySettingsButton = findViewById(R.id.btn_open_connectivity_settings)
        toggleButton = findViewById(R.id.btn_toggle_bridge)
        syncNowButton = findViewById(R.id.btn_sync_now)
        batteryOptButton = findViewById(R.id.btn_battery_optimization)
        statusText = findViewById(R.id.txt_status)
        logText = findViewById(R.id.txt_logs)

        codeInput.setText(BridgeConfig.getRoomCode(this))
        deviceNameInput.setText(BridgeConfig.getDeviceName(this))

        updateHotspotPanel()
        refreshButtonState()
        refreshBatteryOptButton()

        codeInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                updateHotspotPanel()
            }
        })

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

        syncNowButton.setOnClickListener {
            if (!BridgeForegroundService.isSocketConnected()) {
                statusText.text = "ابتدا پل را متصل کنید، سپس همگام‌سازی را بزنید."
            } else {
                BridgeForegroundService.requestSync(this, 100)
                appendLog("درخواست همگام‌سازی مخاطبین، پیامک‌ها و تماس‌ها ارسال شد...")
            }
        }

        batteryOptButton.setOnClickListener {
            requestIgnoreBatteryOptimization()
        }

        toggleButton.setOnClickListener {
            if (BridgeConfig.isActive(this)) {
                stopBridgeService()
            } else {
                val code = codeInput.text.toString().trim()
                val name = deviceNameInput.text.toString().trim().ifEmpty { "گوشی اندروید" }

                if (!Regex("^\\d{6}$").matches(code)) {
                    statusText.text = "کد اتصال باید دقیقاً ۶ رقم باشد."
                    return@setOnClickListener
                }

                BridgeConfig.save(this, code, name, true)
                updateHotspotPanel()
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
        if (BridgeConfig.isActive(this) && !BridgeForegroundService.isSocketConnected()) {
            startBridgeService()
        }
        updateHotspotPanel()
        refreshButtonState()
        refreshBatteryOptButton()
    }

    override fun onStop() {
        unregisterReceiver(statusReceiver)
        super.onStop()
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun refreshBatteryOptButton() {
        if (isIgnoringBatteryOptimizations()) {
            batteryOptButton.visibility = View.GONE
        } else {
            batteryOptButton.visibility = View.VISIBLE
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimization() {
        if (isIgnoringBatteryOptimizations()) {
            refreshBatteryOptButton()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {
            }
        }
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
            !active -> "حالت آفلاین (وای‌فای و هات‌اسپات) آماده است — روی شروع بزنید و کد QR را با آیفون اسکن کنید"
            connected -> "فعال (وای‌فای / هات‌اسپات) — آیفون می‌تواند متصل شود"
            else -> "در حال راه‌اندازی سرویس آفلاین..."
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
            connected -> "فعال (وای‌فای / هات‌اسپات)"
            else -> "در حال برقراری اتصال محلی..."
        }
        appendLog(log)
        updateHotspotPanel()
        refreshButtonState()
    }
}
