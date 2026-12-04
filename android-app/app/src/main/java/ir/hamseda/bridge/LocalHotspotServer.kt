package ir.hamseda.bridge

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class LocalHotspotServer(
    private val context: Context,
    val port: Int = DEFAULT_PORT
) {
    data class OfflineEndpoint(
        val ip: String,
        val kind: String,
        val label: String,
        val priority: Int
    )

    companion object {
        const val DEFAULT_PORT = 8765
        private const val WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

        fun getOfflineEndpoints(): List<OfflineEndpoint> {
            val found = linkedMapOf<String, OfflineEndpoint>()
            try {
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
                while (interfaces.hasMoreElements()) {
                    val nif = interfaces.nextElement()
                    if (!nif.isUp || nif.isLoopback) continue
                    val name = nif.name.lowercase(Locale.US)
                    if (
                        name.startsWith("rmnet") ||
                        name.startsWith("ccmni") ||
                        name.startsWith("pdp") ||
                        name.startsWith("tun") ||
                        name.startsWith("ppp") ||
                        name.startsWith("dummy") ||
                        name.startsWith("v4-") ||
                        name.contains("bt-pan") ||
                        name.contains("bnep") ||
                        name.contains("bluetooth")
                    ) {
                        continue
                    }
                    val addrs = nif.inetAddresses
                    while (addrs.hasMoreElements()) {
                        val addr = addrs.nextElement()
                        if (addr is Inet4Address && !addr.isLoopbackAddress) {
                            val ip = addr.hostAddress ?: continue
                            if (ip.startsWith("192.168.") || ip.startsWith("172.") || ip.startsWith("10.")) {
                                val endpoint = when {
                                    ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.") ->
                                        OfflineEndpoint(ip, "hotspot", "هات‌اسپات وای‌فای", 0)
                                    name.contains("ap") || name.contains("swlan") || name.contains("softap") || name.contains("hotspot") ->
                                        OfflineEndpoint(ip, "hotspot", "هات‌اسپات وای‌فای", 1)
                                    ip.startsWith("172.20.10.") ->
                                        OfflineEndpoint(ip, "iphone_hotspot", "هات‌اسپات آیفون", 2)
                                    name.contains("p2p") || ip.startsWith("192.168.49.") ->
                                        OfflineEndpoint(ip, "p2p", "وای‌فای دایرکت", 3)
                                    name.contains("wlan") ->
                                        OfflineEndpoint(ip, "wifi", "شبکه وای‌فای", 4)
                                    else ->
                                        OfflineEndpoint(ip, "wifi", "وای‌فای / شبکه محلی", 5)
                                }
                                val existing = found[ip]
                                if (existing == null || endpoint.priority < existing.priority) {
                                    found[ip] = endpoint
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {
            }
            return found.values.sortedBy { it.priority }
        }

        fun getLocalIpAddresses(): List<String> {
            return getOfflineEndpoints().map { it.ip }
        }
    }

    private data class WsClient(
        val socket: Socket,
        val output: OutputStream,
        val code: String,
        val role: String,
        val deviceName: String
    ) {
        private val writeLock = Any()

        fun sendText(text: String): Boolean {
            val bytes = text.toByteArray(Charsets.UTF_8)
            return sendFrame(0x1, bytes)
        }

        fun sendPong(payload: ByteArray): Boolean {
            return sendFrame(0xA, payload)
        }

        private fun sendFrame(opcode: Int, payload: ByteArray): Boolean {
            synchronized(writeLock) {
                return try {
                    val header = ByteArrayOutputStream()
                    header.write(0x80 or opcode)
                    val len = payload.size
                    when {
                        len <= 125 -> header.write(len)
                        len <= 65535 -> {
                            header.write(126)
                            header.write((len ushr 8) and 0xFF)
                            header.write(len and 0xFF)
                        }
                        else -> {
                            header.write(127)
                            val longLen = len.toLong()
                            for (shift in 56 downTo 0 step 8) {
                                header.write(((longLen ushr shift) and 0xFF).toInt())
                            }
                        }
                    }
                    output.write(header.toByteArray())
                    if (payload.isNotEmpty()) {
                        output.write(payload)
                    }
                    output.flush()
                    true
                } catch (_: Exception) {
                    try {
                        socket.close()
                    } catch (_: Exception) {
                    }
                    false
                }
            }
        }
    }

    private inner class RoomState(val code: String) {
        val bridgeToken: String = UUID.randomUUID().toString().replace("-", "")
        val createdAt: String = nowIso()
        val androidDevice = JSONObject().apply {
            put("name", "گوشی اندروید")
            put("connected", false)
        }
        val iphoneDevice = JSONObject().apply {
            put("name", "آیفون")
            put("connected", false)
        }
        val messages = mutableListOf<JSONObject>()
        val calls = mutableListOf<JSONObject>()
        val contacts = mutableListOf<JSONObject>()
        val commands = mutableListOf<JSONObject>()

        @Synchronized
        fun toJson(): JSONObject = JSONObject().apply {
            put("code", code)
            put("bridgeToken", bridgeToken)
            put("createdAt", createdAt)
            put("androidDevice", JSONObject(androidDevice.toString()))
            put("iphoneDevice", JSONObject(iphoneDevice.toString()))
            put("messages", JSONArray(messages))
            put("calls", JSONArray(calls))
            put("contacts", JSONArray(contacts))
            put("commands", JSONArray(commands))
        }
    }

    private val rooms = ConcurrentHashMap<String, RoomState>()
    private val roomClients = ConcurrentHashMap<String, CopyOnWriteArrayList<WsClient>>()
    private var serverSocket: ServerSocket? = null
    private var executor: ExecutorService? = null

    @Volatile
    private var running = false

    fun start(): Boolean {
        if (running) return true
        return try {
            val ss = ServerSocket(port)
            ss.reuseAddress = true
            serverSocket = ss
            running = true
            executor = Executors.newCachedThreadPool()
            executor?.execute {
                while (running) {
                    try {
                        val clientSocket = ss.accept()
                        executor?.execute { handleConnection(clientSocket) }
                    } catch (_: Exception) {
                        if (!running) break
                    }
                }
            }
            true
        } catch (_: Exception) {
            running = false
            false
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        for (clients in roomClients.values) {
            for (c in clients) {
                try {
                    c.socket.close()
                } catch (_: Exception) {
                }
            }
        }
        roomClients.clear()
        executor?.shutdownNow()
        executor = null
    }

    private fun getOrCreateRoom(code: String): RoomState {
        return rooms.computeIfAbsent(code) { RoomState(it) }
    }

    private fun generateCode(): String {
        var code: String
        do {
            code = (100000..999999).random().toString()
        } while (rooms.containsKey(code))
        return code
    }

    private fun computePresence(code: String): JSONObject {
        val clients = roomClients[code] ?: emptyList()
        var androidOnline = false
        var iphoneOnline = false
        var count = 0
        for (c in clients) {
            if (!c.socket.isClosed) {
                count += 1
                if (c.role == "android") androidOnline = true
                if (c.role == "iphone") iphoneOnline = true
            }
        }
        return JSONObject().apply {
            put("androidOnline", androidOnline)
            put("iphoneOnline", iphoneOnline)
            put("clientCount", count)
        }
    }

    private fun broadcast(code: String, event: String, payload: Any) {
        val clients = roomClients[code] ?: return
        val serialized = JSONObject().apply {
            put("event", event)
            put("payload", payload)
        }.toString()
        for (client in clients) {
            if (client.socket.isClosed || !client.sendText(serialized)) {
                clients.remove(client)
            }
        }
    }

    private fun sendToRole(code: String, targetRole: String, event: String, payload: Any) {
        val clients = roomClients[code] ?: return
        val serialized = JSONObject().apply {
            put("event", event)
            put("payload", payload)
        }.toString()
        for (client in clients) {
            if (client.role == targetRole) {
                if (client.socket.isClosed || !client.sendText(serialized)) {
                    clients.remove(client)
                }
            }
        }
    }

    private fun handleConnection(socket: Socket) {
        try {
            socket.tcpNoDelay = true
            val input = socket.getInputStream()
            val output = socket.getOutputStream()

            val headerBytes = readHttpHeaderBytes(input) ?: run {
                socket.close()
                return
            }
            val headerText = String(headerBytes, Charsets.ISO_8859_1)
            val lines = headerText.split("\r\n")
            if (lines.isEmpty()) {
                socket.close()
                return
            }

            val requestParts = lines[0].split(" ")
            if (requestParts.size < 2) {
                socket.close()
                return
            }
            val method = requestParts[0].uppercase(Locale.US)
            val rawTarget = requestParts[1]
            val headers = HashMap<String, String>()
            for (i in 1 until lines.size) {
                val idx = lines[i].indexOf(':')
                if (idx > 0) {
                    val k = lines[i].substring(0, idx).trim().lowercase(Locale.US)
                    val v = lines[i].substring(idx + 1).trim()
                    headers[k] = v
                }
            }

            val pathOnly = rawTarget.substringBefore('?')
            val queryParams = parseQueryParams(rawTarget.substringAfter('?', ""))

            if (pathOnly == "/ws" && headers["upgrade"]?.equals("websocket", ignoreCase = true) == true) {
                val wsKey = headers["sec-websocket-key"]
                if (wsKey.isNullOrBlank()) {
                    writeHttpJson(output, 400, """{"error":"Missing Sec-WebSocket-Key"}""")
                    socket.close()
                    return
                }
                handleWebSocketUpgrade(socket, input, output, wsKey, queryParams)
                return
            }

            val contentLen = headers["content-length"]?.toIntOrNull() ?: 0
            val bodyBytes = if (contentLen > 0 && contentLen < 2_000_000) {
                readFixedBytes(input, contentLen)
            } else {
                ByteArray(0)
            }
            val bodyStr = String(bodyBytes, Charsets.UTF_8)

            when {
                method == "OPTIONS" -> {
                    writeHttpEmpty(output, 204)
                }
                method == "GET" && pathOnly == "/api/health" -> {
                    val json = JSONObject().apply {
                        put("ok", true)
                        put("mode", "hotspot")
                        put("rooms", rooms.size)
                    }
                    writeHttpJson(output, 200, json.toString())
                }
                method == "GET" && pathOnly == "/api/rooms/active" -> {
                    val activeCode = BridgeConfig.getRoomCode(context)
                    val room = getOrCreateRoom(activeCode)
                    val res = JSONObject().apply {
                        put("room", room.toJson())
                        put("presence", computePresence(activeCode))
                    }
                    writeHttpJson(output, 200, res.toString())
                }
                method == "POST" && pathOnly == "/api/rooms" -> {
                    val reqJson = try {
                        if (bodyStr.isNotBlank()) JSONObject(bodyStr) else JSONObject()
                    } catch (_: Exception) {
                        JSONObject()
                    }
                    val reqCode = reqJson.optString("code", "").trim()
                    val hostCode = BridgeConfig.getRoomCode(context)
                    val code = if (Regex("^\\d{6}$").matches(reqCode)) reqCode else hostCode
                    val room = getOrCreateRoom(code)
                    val res = JSONObject().apply {
                        put("room", room.toJson())
                        put("presence", computePresence(code))
                    }
                    writeHttpJson(output, 201, res.toString())
                }
                method == "GET" && pathOnly.startsWith("/api/rooms/") -> {
                    val code = pathOnly.removePrefix("/api/rooms/").trim()
                    if (!Regex("^\\d{6}$").matches(code)) {
                        writeHttpJson(output, 400, """{"error":"کد جفت‌سازی باید ۶ رقم باشد."}""")
                    } else {
                        val existing = rooms[code] ?: run {
                            if (code == BridgeConfig.getRoomCode(context)) getOrCreateRoom(code) else null
                        }
                        if (existing == null) {
                            writeHttpJson(output, 404, """{"error":"اتاق جفت‌سازی با این کد یافت نشد."}""")
                        } else {
                            val res = JSONObject().apply {
                                put("room", existing.toJson())
                                put("presence", computePresence(code))
                            }
                            writeHttpJson(output, 200, res.toString())
                        }
                    }
                }
                else -> {
                    serveStaticWebAsset(output, pathOnly)
                }
            }
            socket.close()
        } catch (_: Exception) {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun handleWebSocketUpgrade(
        socket: Socket,
        input: InputStream,
        output: OutputStream,
        wsKey: String,
        query: Map<String, String>
    ) {
        val acceptBytes = MessageDigest.getInstance("SHA-1")
            .digest((wsKey + WS_GUID).toByteArray(Charsets.ISO_8859_1))
        val accept = Base64.encodeToString(acceptBytes, Base64.NO_WRAP)

        val handshake = "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: $accept\r\n\r\n"
        output.write(handshake.toByteArray(Charsets.ISO_8859_1))
        output.flush()

        val code = (query["code"] ?: "").trim()
        val role = if (query["role"] == "android") "android" else "iphone"
        val deviceName = (query["name"] ?: if (role == "android") "گوشی اندروید" else "آیفون").take(48)

        val client = WsClient(socket, output, code, role, deviceName)
        if (!Regex("^\\d{6}$").matches(code)) {
            client.sendText(JSONObject().apply {
                put("event", "error")
                put("payload", JSONObject().apply { put("message", "کد اتصال نامعتبر است.") })
            }.toString())
            socket.close()
            return
        }

        val room = getOrCreateRoom(code)
        val clients = roomClients.computeIfAbsent(code) { CopyOnWriteArrayList() }
        clients.add(client)

        synchronized(room) {
            if (role == "android") {
                room.androidDevice.put("connected", true)
                room.androidDevice.put("name", deviceName)
                room.androidDevice.put("lastSeenAt", nowIso())
            } else {
                room.iphoneDevice.put("connected", true)
                room.iphoneDevice.put("name", deviceName)
                room.iphoneDevice.put("lastSeenAt", nowIso())
            }
        }

        val presence = computePresence(code)
        client.sendText(JSONObject().apply {
            put("event", "room:sync")
            put("payload", JSONObject().apply {
                put("room", room.toJson())
                put("presence", presence)
            })
        }.toString())

        broadcast(code, "presence:update", JSONObject().apply {
            put("presence", presence)
            put("androidDevice", JSONObject(room.androidDevice.toString()))
            put("iphoneDevice", JSONObject(room.iphoneDevice.toString()))
        })

        try {
            val textBuffer = ByteArrayOutputStream()
            while (running && !socket.isClosed) {
                val b1 = input.read()
                if (b1 == -1) break
                val b2 = input.read()
                if (b2 == -1) break

                val fin = (b1 and 0x80) != 0
                val opcode = b1 and 0x0F
                val masked = (b2 and 0x80) != 0
                var len = (b2 and 0x7F).toLong()

                if (len == 126L) {
                    val b3 = input.read()
                    val b4 = input.read()
                    if (b3 == -1 || b4 == -1) break
                    len = (((b3 and 0xFF) shl 8) or (b4 and 0xFF)).toLong()
                } else if (len == 127L) {
                    val lenBytes = readFixedBytes(input, 8)
                    len = 0L
                    for (b in lenBytes) {
                        len = (len shl 8) or (b.toLong() and 0xFF)
                    }
                }
                if (len < 0 || len > 16_000_000L) break

                val maskKey = if (masked) readFixedBytes(input, 4) else null
                val payload = readFixedBytes(input, len.toInt())
                if (maskKey != null) {
                    for (i in payload.indices) {
                        payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                    }
                }

                when (opcode) {
                    0x8 -> break // Close
                    0x9 -> client.sendPong(payload) // Ping -> Pong
                    0xA -> Unit // Pong
                    0x1, 0x0 -> {
                        if (opcode == 0x1) textBuffer.reset()
                        textBuffer.write(payload)
                        if (fin) {
                            val msgText = String(textBuffer.toByteArray(), Charsets.UTF_8)
                            textBuffer.reset()
                            processWsMessage(code, role, msgText)
                        }
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            clients.remove(client)
            try {
                socket.close()
            } catch (_: Exception) {
            }
            val nextPresence = computePresence(code)
            synchronized(room) {
                room.androidDevice.put("connected", nextPresence.optBoolean("androidOnline", false))
                room.iphoneDevice.put("connected", nextPresence.optBoolean("iphoneOnline", false))
            }
            broadcast(code, "presence:update", JSONObject().apply {
                put("presence", nextPresence)
                put("androidDevice", JSONObject(room.androidDevice.toString()))
                put("iphoneDevice", JSONObject(room.iphoneDevice.toString()))
            })
        }
    }

    private fun processWsMessage(code: String, role: String, rawText: String) {
        val parsed = try {
            JSONObject(rawText)
        } catch (_: Exception) {
            return
        }
        val event = parsed.optString("event")
        val payload = parsed.optJSONObject("payload") ?: JSONObject()
        val room = rooms[code] ?: return

        when (event) {
            "sms:incoming" -> {
                val id = payload.optString("id").ifBlank { UUID.randomUUID().toString() }
                val from = normalizeSmsAddress(payload.optString("from"))
                val body = payload.optString("body").trim()
                if (from.isEmpty() || body.isEmpty()) return
                val msg: JSONObject
                synchronized(room) {
                    if (room.messages.any { it.optString("id") == id }) return
                    msg = JSONObject().apply {
                        put("id", id)
                        put("threadNumber", from)
                        resolveContactName(room, from, payload.optString("contactName"))?.let { put("contactName", it) }
                        put("body", body)
                        put("direction", "incoming")
                        put("status", "received")
                        put("timestamp", nowIso())
                        put("read", false)
                        parseSimSlot(payload.opt("simSlot"))?.let { put("simSlot", it) }
                    }
                    room.messages.add(msg)
                }
                broadcast(code, "sms:created", msg)
            }
            "sms:send" -> {
                val id = payload.optString("id").ifBlank { UUID.randomUUID().toString() }
                val to = normalizeSmsAddress(payload.optString("to"))
                val body = payload.optString("body").trim()
                if (to.isEmpty() || body.isEmpty()) return
                val simSlot = parseSimSlot(payload.opt("simSlot"))
                val msg: JSONObject
                val cmd: JSONObject
                synchronized(room) {
                    if (room.messages.any { it.optString("id") == id }) return
                    msg = JSONObject().apply {
                        put("id", id)
                        put("threadNumber", to)
                        resolveContactName(room, to, payload.optString("contactName"))?.let { put("contactName", it) }
                        put("body", body)
                        put("direction", "outgoing")
                        put("status", "queued")
                        put("timestamp", nowIso())
                        put("read", true)
                        if (simSlot != null) put("simSlot", simSlot)
                    }
                    cmd = JSONObject().apply {
                        put("id", UUID.randomUUID().toString())
                        put("type", "send_sms")
                        put("payload", JSONObject().apply {
                            put("messageId", id)
                            put("to", to)
                            put("body", body)
                            if (simSlot != null) put("simSlot", simSlot)
                        })
                        put("status", "pending")
                        put("createdAt", nowIso())
                    }
                    room.messages.add(msg)
                    room.commands.add(cmd)
                }
                broadcast(code, "sms:created", msg)
                broadcast(code, "command:queued", cmd)
            }
            "sms:status" -> {
                val messageId = payload.optString("messageId")
                val status = if (payload.optString("status") == "failed") "failed" else "sent"
                var updatedMsg: JSONObject? = null
                val updatedCmds = mutableListOf<JSONObject>()
                synchronized(room) {
                    val msg = room.messages.firstOrNull { it.optString("id") == messageId }
                    if (msg != null) {
                        msg.put("status", status)
                        updatedMsg = JSONObject(msg.toString())
                        for (cmd in room.commands) {
                            val cmdPayload = cmd.optJSONObject("payload")
                            if (cmdPayload?.optString("messageId") == messageId && cmd.optString("status") == "pending") {
                                cmd.put("status", if (status == "failed") "failed" else "acked")
                                updatedCmds.add(JSONObject(cmd.toString()))
                            }
                        }
                    }
                }
                updatedMsg?.let { broadcast(code, "sms:updated", it) }
                updatedCmds.forEach { broadcast(code, "command:updated", it) }
            }
            "sms:mark_read" -> {
                val threadNumber = normalizeSmsAddress(payload.optString("threadNumber"))
                var changed = false
                synchronized(room) {
                    for (msg in room.messages) {
                        if (msg.optString("threadNumber") == threadNumber && !msg.optBoolean("read", true)) {
                            msg.put("read", true)
                            changed = true
                        }
                    }
                }
                if (changed) {
                    broadcast(code, "thread:read", JSONObject().apply { put("threadNumber", threadNumber) })
                }
            }
            "call:incoming" -> {
                val id = payload.optString("id").ifBlank { UUID.randomUUID().toString() }
                val number = normalizePhone(payload.optString("from").ifBlank { payload.optString("number") })
                if (number.isEmpty()) return
                val call: JSONObject
                synchronized(room) {
                    if (room.calls.any { it.optString("id") == id }) return
                    call = JSONObject().apply {
                        put("id", id)
                        put("number", number)
                        resolveContactName(room, number, payload.optString("contactName"))?.let { put("contactName", it) }
                        put("direction", "incoming")
                        put("status", "ringing")
                        put("startedAt", nowIso())
                        put("durationSec", 0)
                        parseSimSlot(payload.opt("simSlot"))?.let { put("simSlot", it) }
                    }
                    room.calls.add(0, call)
                }
                broadcast(code, "call:state", call)
            }
            "call:dial" -> {
                val id = payload.optString("id").ifBlank { UUID.randomUUID().toString() }
                val number = normalizeDialTarget(payload.optString("to").ifBlank { payload.optString("number") })
                if (number.isEmpty()) return
                val simSlot = parseSimSlot(payload.opt("simSlot")) ?: 1
                val isUssd = number.contains("*") || number.contains("#")
                val call: JSONObject
                val cmd: JSONObject
                synchronized(room) {
                    if (room.calls.any { it.optString("id") == id }) return
                    call = JSONObject().apply {
                        put("id", id)
                        put("number", number)
                        if (isUssd) {
                            put("contactName", "کد دستوری USSD")
                        } else {
                            resolveContactName(room, number, payload.optString("contactName"))?.let { put("contactName", it) }
                        }
                        put("direction", "outgoing")
                        put("status", if (isUssd) "ended" else "ringing")
                        put("startedAt", nowIso())
                        if (isUssd) put("endedAt", nowIso())
                        put("durationSec", 0)
                        put("simSlot", simSlot)
                    }
                    cmd = JSONObject().apply {
                        put("id", UUID.randomUUID().toString())
                        put("type", "dial_call")
                        put("payload", JSONObject().apply {
                            put("callId", id)
                            put("to", number)
                            put("simSlot", simSlot)
                        })
                        put("status", "pending")
                        put("createdAt", nowIso())
                    }
                    room.calls.add(0, call)
                    room.commands.add(cmd)
                }
                broadcast(code, "call:state", call)
                broadcast(code, "command:queued", cmd)
            }
            "call:answer" -> {
                val callId = payload.optString("callId")
                var callCopy: JSONObject? = null
                var cmd: JSONObject? = null
                synchronized(room) {
                    val call = room.calls.firstOrNull { it.optString("id") == callId }
                    if (call != null && call.optString("status") == "ringing") {
                        call.put("status", "active")
                        call.put("answeredAt", nowIso())
                        cmd = JSONObject().apply {
                            put("id", UUID.randomUUID().toString())
                            put("type", "answer_call")
                            put("payload", JSONObject().apply { put("callId", callId) })
                            put("status", "pending")
                            put("createdAt", nowIso())
                        }
                        room.commands.add(cmd!!)
                        callCopy = JSONObject(call.toString())
                    }
                }
                callCopy?.let { broadcast(code, "call:state", it) }
                cmd?.let { broadcast(code, "command:queued", it) }
            }
            "call:end" -> {
                val callId = payload.optString("callId")
                val reason = payload.optString("reason", "ended")
                var callCopy: JSONObject? = null
                var cmd: JSONObject? = null
                synchronized(room) {
                    val call = room.calls.firstOrNull { it.optString("id") == callId }
                    val st = call?.optString("status")
                    if (call != null && (st == "ringing" || st == "active")) {
                        if (st == "ringing") {
                            val nextStatus = if (reason == "rejected") "rejected" else "missed"
                            call.put("status", nextStatus)
                            if (call.optString("direction") == "incoming" && nextStatus == "missed") {
                                call.put("direction", "missed")
                            }
                        } else {
                            call.put("status", "ended")
                        }
                        call.put("endedAt", nowIso())
                        cmd = JSONObject().apply {
                            put("id", UUID.randomUUID().toString())
                            put("type", "end_call")
                            put("payload", JSONObject().apply { put("callId", callId) })
                            put("status", "pending")
                            put("createdAt", nowIso())
                        }
                        room.commands.add(cmd!!)
                        callCopy = JSONObject(call.toString())
                    }
                }
                callCopy?.let { broadcast(code, "call:state", it) }
                cmd?.let { broadcast(code, "command:queued", it) }
            }
            "device:telemetry" -> {
                if (role == "android") {
                    synchronized(room) {
                        payload.optString("name").trim().takeIf { it.isNotEmpty() }?.let {
                            room.androidDevice.put("name", it.take(48))
                        }
                        if (payload.has("battery")) {
                            room.androidDevice.put("battery", payload.optInt("battery").coerceIn(0, 100))
                        }
                        payload.optString("simOperator").trim().takeIf { it.isNotEmpty() }?.let {
                            room.androidDevice.put("simOperator", it.take(32))
                        }
                        if (payload.has("signalStrength")) {
                            room.androidDevice.put("signalStrength", payload.optInt("signalStrength").coerceIn(0, 4))
                        }
                        payload.optJSONArray("simCards")?.let {
                            room.androidDevice.put("simCards", it)
                        }
                        room.androidDevice.put("lastSeenAt", nowIso())
                    }
                    broadcast(code, "device:updated", JSONObject().apply {
                        put("androidDevice", JSONObject(room.androidDevice.toString()))
                        put("iphoneDevice", JSONObject(room.iphoneDevice.toString()))
                    })
                }
            }
            "contact:upsert" -> {
                val number = normalizePhone(payload.optString("number"))
                val name = payload.optString("name").trim()
                if (number.isEmpty() || name.isEmpty()) return
                val id = payload.optString("id").ifBlank { UUID.randomUUID().toString() }
                val contactsJson = synchronized(room) {
                    val idx = room.contacts.indexOfFirst { it.optString("id") == id || it.optString("number") == number }
                    val contact = JSONObject().apply {
                        put("id", if (idx >= 0) room.contacts[idx].optString("id") else id)
                        put("name", name)
                        put("number", number)
                        put("source", "manual")
                    }
                    if (idx >= 0) room.contacts[idx] = contact else room.contacts.add(contact)
                    JSONArray(room.contacts)
                }
                broadcast(code, "contacts:sync", contactsJson)
            }
            "contact:delete" -> {
                val id = payload.optString("id")
                val contactsJson = synchronized(room) {
                    room.contacts.removeAll { it.optString("id") == id }
                    JSONArray(room.contacts)
                }
                broadcast(code, "contacts:sync", contactsJson)
            }
            "contacts:bulk_sync" -> {
                val incoming = payload.optJSONArray("contacts") ?: JSONArray()
                val (contactsJson, roomJson) = synchronized(room) {
                    val manual = room.contacts.filter { it.optString("source") != "android" }
                    val merged = LinkedHashMap<String, JSONObject>()
                    for (mc in manual) {
                        merged[mc.optString("number")] = mc
                    }
                    for (i in 0 until incoming.length()) {
                        val item = incoming.optJSONObject(i) ?: continue
                        val number = normalizePhone(item.optString("number"))
                        val name = item.optString("name").trim()
                        if (number.isEmpty() || name.isEmpty()) continue
                        if (merged[number]?.optString("source") == "manual") continue
                        merged[number] = JSONObject().apply {
                            put("id", item.optString("id").ifBlank { "android-contact-$number" })
                            put("name", name.take(64))
                            put("number", number)
                            put("source", "android")
                        }
                    }
                    room.contacts.clear()
                    room.contacts.addAll(merged.values)
                    for (m in room.messages) {
                        resolveContactName(room, m.optString("threadNumber"), m.optString("contactName"))?.let {
                            m.put("contactName", it)
                        }
                    }
                    for (c in room.calls) {
                        resolveContactName(room, c.optString("number"), c.optString("contactName"))?.let {
                            c.put("contactName", it)
                        }
                    }
                    Pair(JSONArray(room.contacts), room.toJson())
                }
                val presence = computePresence(code)
                broadcast(code, "contacts:sync", contactsJson)
                broadcast(code, "room:sync", JSONObject().apply {
                    put("room", roomJson)
                    put("presence", presence)
                })
            }
            "sms:bulk_sync" -> {
                val incoming = payload.optJSONArray("messages") ?: JSONArray()
                val hasMore = payload.optBoolean("hasMore", false)
                val (messagesJson, roomJson) = synchronized(room) {
                    val existingIds = room.messages.map { it.optString("id") }.toHashSet()
                    for (i in 0 until incoming.length()) {
                        val item = incoming.optJSONObject(i) ?: continue
                        val id = item.optString("id").ifBlank { "android-sms-${UUID.randomUUID()}" }
                        if (existingIds.contains(id)) continue
                        val addr = normalizeSmsAddress(item.optString("threadNumber").ifBlank { item.optString("from") })
                        val body = item.optString("body").trim()
                        if (addr.isEmpty() || body.isEmpty()) continue
                        val direction = if (item.optString("direction") == "outgoing") "outgoing" else "incoming"
                        existingIds.add(id)
                        room.messages.add(JSONObject().apply {
                            put("id", id)
                            put("threadNumber", addr)
                            resolveContactName(room, addr, item.optString("contactName"))?.let { put("contactName", it) }
                            put("body", body)
                            put("direction", direction)
                            put("status", if (direction == "outgoing") "sent" else "received")
                            put("timestamp", item.optString("timestamp").ifBlank { nowIso() })
                            put("read", item.optBoolean("read", true))
                            parseSimSlot(item.opt("simSlot"))?.let { put("simSlot", it) }
                        })
                    }
                    room.messages.sortBy { it.optString("timestamp") }
                    if (room.messages.size > 500) {
                        val trimmed = room.messages.takeLast(500)
                        room.messages.clear()
                        room.messages.addAll(trimmed)
                    }
                    Pair(JSONArray(room.messages), room.toJson())
                }
                val presence = computePresence(code)
                broadcast(code, "sms:bulk_synced", JSONObject().apply {
                    put("messages", messagesJson)
                    put("hasMore", hasMore)
                })
                broadcast(code, "room:sync", JSONObject().apply {
                    put("room", roomJson)
                    put("presence", presence)
                })
            }
            "calls:bulk_sync" -> {
                val incoming = payload.optJSONArray("calls") ?: JSONArray()
                val (callsJson, roomJson) = synchronized(room) {
                    val existingIds = room.calls.map { it.optString("id") }.toHashSet()
                    for (i in 0 until incoming.length()) {
                        val item = incoming.optJSONObject(i) ?: continue
                        val id = item.optString("id").ifBlank { "android-call-${UUID.randomUUID()}" }
                        if (existingIds.contains(id)) continue
                        val number = normalizePhone(item.optString("number")).ifBlank {
                            item.optString("number").trim().ifBlank { "شماره ناشناس" }
                        }
                        val direction = when (item.optString("direction")) {
                            "incoming", "outgoing", "missed" -> item.optString("direction")
                            else -> "incoming"
                        }
                        val status = when (item.optString("status")) {
                            "ringing", "active", "ended", "missed", "rejected" -> item.optString("status")
                            else -> if (direction == "missed") "missed" else "ended"
                        }
                        existingIds.add(id)
                        room.calls.add(JSONObject().apply {
                            put("id", id)
                            put("number", number)
                            resolveContactName(room, number, item.optString("contactName"))?.let { put("contactName", it) }
                            put("direction", direction)
                            put("status", status)
                            put("startedAt", item.optString("startedAt").ifBlank { nowIso() })
                            put("durationSec", item.optInt("durationSec", 0).coerceAtLeast(0))
                            parseSimSlot(item.opt("simSlot"))?.let { put("simSlot", it) }
                        })
                    }
                    room.calls.sortByDescending { it.optString("startedAt") }
                    if (room.calls.size > 250) {
                        val trimmed = room.calls.take(250)
                        room.calls.clear()
                        room.calls.addAll(trimmed)
                    }
                    Pair(JSONArray(room.calls), room.toJson())
                }
                val presence = computePresence(code)
                broadcast(code, "calls:bulk_synced", JSONObject().apply {
                    put("calls", callsJson)
                })
                broadcast(code, "room:sync", JSONObject().apply {
                    put("room", roomJson)
                    put("presence", presence)
                })
            }
            "sync:request" -> {
                val scope = payload.optString("scope", "all")
                val limit = payload.optInt("limit", 80).coerceIn(20, 400)
                sendToRole(code, "android", "sync:pull", JSONObject().apply {
                    put("scope", scope)
                    put("limit", limit)
                })
            }
            "ping" -> {
                sendToRole(code, role, "pong", JSONObject().apply {
                    put("ts", System.currentTimeMillis())
                })
            }
            "ussd:result" -> {
                val msg = payload.optString("message").trim()
                if (msg.isNotEmpty()) {
                    broadcast(code, "ussd:result", JSONObject().apply {
                        put("id", payload.optString("id").ifBlank { UUID.randomUUID().toString() })
                        put("code", normalizeDialTarget(payload.optString("code")))
                        put("simSlot", parseSimSlot(payload.opt("simSlot")) ?: 1)
                        put("message", msg)
                        put("success", payload.optBoolean("success", false))
                        put("timestamp", nowIso())
                    })
                }
            }
            "command:ack" -> {
                val cmdId = payload.optString("commandId")
                val ackStatus = if (payload.optString("status") == "failed") "failed" else "acked"
                var updatedCmd: JSONObject? = null
                var updatedMsg: JSONObject? = null
                synchronized(room) {
                    val cmd = room.commands.firstOrNull { it.optString("id") == cmdId }
                    if (cmd != null) {
                        cmd.put("status", ackStatus)
                        updatedCmd = JSONObject(cmd.toString())
                        if (cmd.optString("type") == "send_sms") {
                            val msgId = cmd.optJSONObject("payload")?.optString("messageId")
                            if (!msgId.isNullOrEmpty()) {
                                val msg = room.messages.firstOrNull { it.optString("id") == msgId }
                                if (msg != null) {
                                    msg.put("status", if (ackStatus == "failed") "failed" else "sent")
                                    updatedMsg = JSONObject(msg.toString())
                                }
                            }
                        }
                    }
                }
                updatedMsg?.let { broadcast(code, "sms:updated", it) }
                updatedCmd?.let { broadcast(code, "command:updated", it) }
            }
            "webrtc:signal" -> {
                val targetRole = if (role == "iphone") "android" else "iphone"
                payload.put("fromRole", role)
                sendToRole(code, targetRole, "webrtc:signal", payload)
            }
        }
    }

    private fun serveStaticWebAsset(output: OutputStream, rawPath: String) {
        val clean = rawPath.trimStart('/').replace("..", "")
        val targetPath = if (clean.isEmpty()) "index.html" else clean
        val directStream = openWebAsset(targetPath)
        if (directStream != null) {
            val bytes = directStream.use { it.readBytes() }
            writeHttpBytes(output, 200, mimeTypeFor(targetPath), bytes)
            return
        }

        val lower = targetPath.lowercase(Locale.US)
        val isStaticFileRequest = lower.startsWith("assets/") ||
            lower.endsWith(".js") ||
            lower.endsWith(".mjs") ||
            lower.endsWith(".css") ||
            lower.endsWith(".png") ||
            lower.endsWith(".svg") ||
            lower.endsWith(".ico") ||
            lower.endsWith(".webmanifest") ||
            lower.endsWith(".json") ||
            lower.endsWith(".woff2")

        if (isStaticFileRequest) {
            writeHttpJson(output, 404, """{"error":"Asset not found"}""")
            return
        }

        val indexStream = openWebAsset("index.html")
        if (indexStream != null) {
            val bytes = indexStream.use { it.readBytes() }
            writeHttpBytes(output, 200, mimeTypeFor("index.html"), bytes)
            return
        }

        val fallbackHtml = """
            <!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"/>
            <meta name="viewport" content="width=device-width,initial-scale=1"/>
            <title>هم‌صدا · نقطه اتصال آفلاین</title></head>
            <body style="font-family:sans-serif;padding:24px;text-align:center;">
            <h2>سرور آفلاین نقطه اتصال هم‌صدا فعال است</h2>
            <p>فایل‌های نسخه وب در APK باندل نشده‌اند. نسخه ساخته شده با GitHub Actions را نصب کنید.</p>
            </body></html>
        """.trimIndent().toByteArray(Charsets.UTF_8)
        writeHttpBytes(output, 200, "text/html; charset=utf-8", fallbackHtml)
    }

    private fun openWebAssetExists(path: String): Boolean {
        return try {
            context.assets.open("web/$path").close()
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun openWebAsset(path: String): InputStream? {
        return try {
            context.assets.open("web/$path")
        } catch (_: Exception) {
            null
        }
    }

    private fun mimeTypeFor(path: String): String {
        val lower = path.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") -> "text/html; charset=utf-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript; charset=utf-8"
            lower.endsWith(".css") -> "text/css; charset=utf-8"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/manifest+json; charset=utf-8"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".woff2") -> "font/woff2"
            else -> "application/octet-stream"
        }
    }

    private fun readHttpHeaderBytes(input: InputStream): ByteArray? {
        val buf = ByteArrayOutputStream()
        var state = 0
        while (buf.size() < 32768) {
            val b = input.read()
            if (b == -1) return null
            buf.write(b)
            state = when {
                (state == 0 || state == 2) && b == '\r'.code -> state + 1
                state == 1 && b == '\n'.code -> 2
                state == 3 && b == '\n'.code -> 4
                else -> 0
            }
            if (state == 4) return buf.toByteArray()
        }
        return null
    }

    private fun readFixedBytes(input: InputStream, count: Int): ByteArray {
        val result = ByteArray(count)
        var offset = 0
        while (offset < count) {
            val read = input.read(result, offset, count - offset)
            if (read == -1) throw EOFException("Unexpected end of stream")
            offset += read
        }
        return result
    }

    private fun writeHttpEmpty(output: OutputStream, status: Int) {
        val headers = "HTTP/1.1 $status No Content\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type, Authorization, x-bridge-token\r\n" +
            "Connection: close\r\n\r\n"
        output.write(headers.toByteArray(Charsets.ISO_8859_1))
        output.flush()
    }

    private fun writeHttpJson(output: OutputStream, status: Int, json: String) {
        writeHttpBytes(output, status, "application/json; charset=utf-8", json.toByteArray(Charsets.UTF_8))
    }

    private fun writeHttpBytes(output: OutputStream, status: Int, contentType: String, body: ByteArray) {
        val statusText = when (status) {
            200 -> "OK"
            201 -> "Created"
            400 -> "Bad Request"
            404 -> "Not Found"
            else -> "OK"
        }
        val headers = "HTTP/1.1 $status $statusText\r\n" +
            "Content-Type: $contentType\r\n" +
            "Content-Length: ${body.size}\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: Content-Type, Authorization, x-bridge-token\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n"
        output.write(headers.toByteArray(Charsets.ISO_8859_1))
        output.write(body)
        output.flush()
    }

    private fun parseQueryParams(query: String): Map<String, String> {
        if (query.isBlank()) return emptyMap()
        val map = HashMap<String, String>()
        for (pair in query.split('&')) {
            val idx = pair.indexOf('=')
            if (idx > 0) {
                val k = URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                val v = URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                map[k] = v
            }
        }
        return map
    }

    private fun normalizeDigitsOnly(input: String): String {
        val sb = StringBuilder(input.length)
        for (ch in input.trim()) {
            when (ch) {
                in '۰'..'۹' -> sb.append(('0'.code + (ch - '۰')).toChar())
                in '٠'..'٩' -> sb.append(('0'.code + (ch - '٠')).toChar())
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    private fun normalizePhone(input: String): String {
        return normalizeDigitsOnly(input).replace(Regex("[^\\d+]"), "")
    }

    private fun normalizeDialTarget(input: String): String {
        return normalizeDigitsOnly(input).replace(Regex("[^\\d+*#]"), "")
    }

    private fun normalizeSmsAddress(input: String): String {
        val converted = normalizeDigitsOnly(input)
        if (converted.isEmpty()) return ""
        if (Regex("[a-zA-Z\\u0600-\\u06FF]").containsMatchIn(converted)) {
            return converted.take(48)
        }
        return converted.replace(Regex("[^\\d+]"), "")
    }

    private fun parseSimSlot(raw: Any?): Int? {
        return when (raw) {
            1, "1" -> 1
            2, "2" -> 2
            else -> null
        }
    }

    private fun resolveContactName(room: RoomState, phone: String, explicitName: String?): String? {
        if (!explicitName.isNullOrBlank()) return explicitName.trim()
        val normalized = normalizePhone(phone)
        if (normalized.isEmpty()) return null
        val match = room.contacts.firstOrNull { c ->
            val cn = normalizePhone(c.optString("number"))
            cn == normalized || (cn.length >= 9 && normalized.endsWith(cn.takeLast(9)))
        }
        return match?.optString("name")?.takeIf { it.isNotBlank() }
    }

    private fun nowIso(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }
}
