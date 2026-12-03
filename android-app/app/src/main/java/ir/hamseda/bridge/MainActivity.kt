package ir.hamseda.bridge

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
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
    private lateinit var toggleButton: Button
    private lateinit var testRelayButton: Button
    private lateinit var syncNowButton: Button
    private lateinit var statusText: TextView
    private lateinit var logText: TextView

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
        toggleButton = findViewById(R.id.btn_toggle_bridge)
        testRelayButton = findViewById(R.id.btn_test_relay)
        syncNowButton = findViewById(R.id.btn_sync_now)
        statusText = findViewById(R.id.txt_status)
        logText = findViewById(R.id.txt_logs)

        codeInput.setText(BridgeConfig.getRoomCode(this))
        relayInput.setText(BridgeConfig.getRelayUrl(this))
        deviceNameInput.setText(BridgeConfig.getDeviceName(this))

        refreshButtonState()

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
                applyParsedPairingLinkIfPresent()
                val code = codeInput.text.toString().trim()
                val relay = relayInput.text.toString().trim().trimEnd('/')
                val name = deviceNameInput.text.toString().trim().ifEmpty { "گوشی اندروید" }

                if (!Regex("^\\d{6}$").matches(code)) {
                    statusText.text = "کد اتصال باید دقیقاً ۶ رقم باشد."
                    return@setOnClickListener
                }
                if (!relay.startsWith("http://", ignoreCase = true) && !relay.startsWith("https://", ignoreCase = true)) {
                    statusText.text = "آدرس سرور رله را وارد کنید (مثلاً https://hamseda-relay.onrender.com یا http://192.168.1.10:3000)."
                    return@setOnClickListener
                }
                if (BridgeConfig.isAiStudioProxyUrl(relay)) {
                    statusText.text = "آدرس پیش‌نمایش AI Studio (ais-pre / ais-dev) به‌دلیل قفل ورود گوگل روی اندروید کار نمی‌کند."
                    appendLog("سرور رله Node.js خود را روی Render، Railway یا شبکه لوکال اجرا کرده و آدرس آن را وارد کنید.")
                    return@setOnClickListener
                }

                BridgeConfig.save(this, code, relay, name, true)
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
        refreshButtonState()
    }

    override fun onStop() {
        unregisterReceiver(statusReceiver)
        super.onStop()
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
            appendLog("آدرس‌های ais-pre و ais-dev نیاز به کوکی مرورگر گوگل دارند. از سرور Render یا IP لوکال استفاده کنید.")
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
            !active -> "آماده اتصال — کد ۶ رقمی آیفون و آدرس سرور رله را وارد کنید"
            connected -> "متصل به آیفون — انتقال خودکار تماس و پیامک فعال است"
            else -> "در حال برقراری اتصال زنده با سرور..."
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
            connected -> "متصل به آیفون — پل فعال است"
            else -> "خطا در اتصال به سرور رله"
        }
        appendLog(log)
        refreshButtonState()
    }
}
