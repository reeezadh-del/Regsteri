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

class MainActivity : AppCompatActivity() {

    private lateinit var codeInput: EditText
    private lateinit var relayInput: EditText
    private lateinit var deviceNameInput: EditText
    private lateinit var toggleButton: Button
    private lateinit var statusText: TextView
    private lateinit var logText: TextView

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
        statusText = findViewById(R.id.txt_status)
        logText = findViewById(R.id.txt_logs)

        codeInput.setText(BridgeConfig.getRoomCode(this))
        relayInput.setText(BridgeConfig.getRelayUrl(this))
        deviceNameInput.setText(BridgeConfig.getDeviceName(this))

        refreshButtonState()

        toggleButton.setOnClickListener {
            if (BridgeConfig.isActive(this)) {
                stopBridgeService()
            } else {
                val code = codeInput.text.toString().trim()
                val relay = relayInput.text.toString().trim()
                val name = deviceNameInput.text.toString().trim().ifEmpty { "گوشی اندروید" }

                if (!Regex("^\\d{6}$").matches(code)) {
                    statusText.text = "کد اتصال باید دقیقاً ۶ رقم باشد."
                    return@setOnClickListener
                }
                if (!relay.startsWith("http://") && !relay.startsWith("https://")) {
                    statusText.text = "آدرس سرور رله معتبر نیست."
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
            !active -> "آماده اتصال — کد ۶ رقمی آیفون را وارد کنید"
            connected -> "متصل به آیفون — انتقال خودکار تماس و پیامک فعال است"
            else -> "در حال برقراری اتصال زنده با سرور..."
        }
    }

    private fun updateUiStatus(connected: Boolean, log: String) {
        val active = BridgeConfig.isActive(this)
        statusText.text = when {
            !active -> "متوقف شده"
            connected -> "متصل به آیفون — پل فعال است"
            else -> "در حال اتصال مجدد..."
        }
        if (log.isNotBlank()) {
            val prev = logText.text.toString()
            val lines = (listOf("• $log") + prev.lines().filter { it.isNotBlank() }).take(8)
            logText.text = lines.joinToString("\n")
        }
        refreshButtonState()
    }
}
