package ir.hamseda.bridge

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.ContactsContract

object BridgeConfig {
    private const val PREFS = "hamseda_prefs"
    private const val KEY_CODE = "room_code"
    private const val KEY_RELAY = "relay_url"
    private const val KEY_NAME = "device_name"
    private const val KEY_ACTIVE = "bridge_active"
    private const val KEY_HOTSPOT_MODE = "hotspot_mode"

    const val DEFAULT_RELAY_URL = ""
    const val ACTION_STATUS = "ir.hamseda.bridge.STATUS_UPDATE"
    const val EXTRA_CONNECTED = "connected"
    const val EXTRA_LOG = "log"

    fun isAiStudioProxyUrl(url: String): Boolean {
        val lower = url.trim().lowercase()
        return (lower.contains("ais-pre-") || lower.contains("ais-dev-")) && lower.contains(".run.app")
    }

    fun getRoomCode(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_CODE, "") ?: ""
        if (Regex("^\\d{6}$").matches(existing)) return existing
        val generated = (100000..999999).random().toString()
        prefs.edit().putString(KEY_CODE, generated).apply()
        return generated
    }

    fun getRelayUrl(context: Context): String {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_RELAY, DEFAULT_RELAY_URL) ?: DEFAULT_RELAY_URL
        val clean = raw.trim().trimEnd('/')
        if (isAiStudioProxyUrl(clean)) {
            return ""
        }
        return clean
    }

    fun getDeviceName(context: Context): String {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_NAME, android.os.Build.MODEL ?: "گوشی اندروید") ?: "گوشی اندروید"
    }

    fun isActive(context: Context): Boolean {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_ACTIVE, false)
    }

    fun isHotspotMode(context: Context): Boolean {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_HOTSPOT_MODE, false)
    }

    fun setHotspotMode(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_HOTSPOT_MODE, enabled)
            .apply()
    }

    fun save(context: Context, code: String, relayUrl: String, deviceName: String, active: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_CODE, code.trim())
            .putString(KEY_RELAY, relayUrl.trim().trimEnd('/'))
            .putString(KEY_NAME, deviceName.trim())
            .putBoolean(KEY_ACTIVE, active)
            .apply()
    }

    fun setActive(context: Context, active: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(KEY_ACTIVE, active)
            .apply()
    }

    fun parsePairingUrl(input: String): Pair<String?, String?> {
        val trimmed = input.trim()
        if (!trimmed.startsWith("http://", ignoreCase = true) && !trimmed.startsWith("https://", ignoreCase = true)) {
            return Pair(null, null)
        }
        return try {
            val uri = Uri.parse(trimmed)
            val code = uri.getQueryParameter("code")?.trim()?.takeIf { Regex("^\\d{6}$").matches(it) }
            val relay = uri.getQueryParameter("relay")?.trim()?.trimEnd('/')
                ?.takeIf { it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true) }
            Pair(code, relay)
        } catch (_: Exception) {
            Pair(null, null)
        }
    }

    fun lookupContactName(context: Context, phoneNumber: String): String? {
        return try {
            val uri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(phoneNumber)
            )
            val cursor: Cursor? = context.contentResolver.query(
                uri,
                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                null,
                null,
                null
            )
            cursor?.use {
                if (it.moveToFirst()) {
                    it.getString(0)
                } else {
                    null
                }
            }
        } catch (_: Exception) {
            null
        }
    }
}
