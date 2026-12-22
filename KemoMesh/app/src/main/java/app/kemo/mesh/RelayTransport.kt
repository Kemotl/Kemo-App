package app.kemo.mesh

import android.util.Base64
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject

/**
 * Internet transport through the relay server (server/server.js).
 *  - logs in by proving it owns its private key (no password)
 *  - the server only sees ciphertext and the sender/receiver ids
 *  - a message is "sent" only when the server confirms the receiver is online and got it;
 *    otherwise it stays in the Outbox and is retried when the receiver shows up
 */
class RelayTransport(
    private val me: Crypto.KeyPair,
    private val displayName: () -> String,
    private val username: () -> String,
    private val idToken: () -> String?
) : Transport {

    override val name = "Relay"
    override val priority = 0
    override val canRelay = false
    override var onReceive: ((peerId: String, data: ByteArray) -> Unit)? = null
    override var onPeerUp: ((peerId: String) -> Unit)? = null

    /** off | connecting | online | error:<reason> */
    val state = MutableStateFlow("off")

    private val onlineIds = ConcurrentHashMap.newKeySet<String>()
    private val client = OkHttpClient.Builder()
        .connectTimeout(75, TimeUnit.SECONDS)         // free hosts can take a minute to wake up
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, _ -> })

    @Volatile private var ws: WebSocket? = null
    @Volatile private var authed = false
    @Volatile private var url = ""
    @Volatile private var watchIds: Set<String> = emptySet()
    private var job: Job? = null
    private val seq = AtomicInteger(1)
    private val pending = ConcurrentHashMap<Int, CompletableDeferred<Boolean>>()
    private val finds = ConcurrentHashMap<Int, CompletableDeferred<JSONObject?>>()

    override suspend fun start() {}

    override suspend fun stop() {
        close()
    }

    fun close() {
        job?.cancel()
        ws?.cancel()
        scope.cancel()
    }

    override fun peers(): Set<String> = if (authed) onlineIds.toSet() else emptySet()

    @Synchronized
    fun setUrl(u: String) {
        url = u
        restart()
    }

    @Synchronized
    fun reconnect() {
        restart()
    }

    fun watch(ids: Set<String>) {
        watchIds = ids
        val s = ws
        if (authed && s != null) sendWatch(s)
    }

    private fun sendWatch(s: WebSocket) {
        s.send(JSONObject().put("t", "watch").put("ids", JSONArray(watchIds.toList())).toString())
    }

    private fun restart() {
        job?.cancel()
        ws?.cancel()
        job = null
        authed = false
        onlineIds.clear()
        val u = url
        if (u.isBlank()) {
            state.value = "off"
            return
        }
        job = scope.launch {
            var backoff = 2000L
            while (isActive) {
                val result = connectOnce(u)     // 0 = failed before login, 1 = was logged in then dropped, 2 = refused
                val wait = when (result) {
                    2 -> 60_000L
                    1 -> 2_000L
                    else -> backoff
                }
                backoff = if (result == 1) 2_000L else minOf(backoff * 2, 30_000L)
                delay(wait)
            }
        }
    }

    private fun failPending() {
        for (d in pending.values) d.complete(false)
        pending.clear()
        for (d in finds.values) d.complete(null)
        finds.clear()
    }

    private suspend fun connectOnce(u: String): Int {
        state.value = "connecting"
        authed = false
        var refused = false
        var everLoggedIn = false
        val closed = CompletableDeferred<Unit>()

        val listener = object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                val m = try {
                    JSONObject(text)
                } catch (e: Exception) {
                    return
                }
                when (m.optString("t")) {
                    "challenge" -> {
                        try {
                            val spub = Base64.decode(m.getString("spub"), Base64.NO_WRAP)
                            val nonce = m.getString("nonce")
                            val h = JSONObject()
                                .put("t", "hello")
                                .put("pub", Base64.encodeToString(me.pub, Base64.NO_WRAP))
                                .put("name", displayName())
                                .put("user", username())
                                .put("tag", Crypto.authTag(me.priv, spub, nonce))
                            val tok = idToken()
                            if (tok != null) h.put("idToken", tok)
                            webSocket.send(h.toString())
                        } catch (e: Exception) {
                            webSocket.close(1000, "bad challenge")
                        }
                    }
                    "hello_ok" -> {
                        authed = true
                        everLoggedIn = true
                        state.value = "online"
                        sendWatch(webSocket)
                    }
                    "hello_err" -> {
                        refused = true
                        state.value = "error:" + m.optString("reason")
                        webSocket.close(1000, "refused")
                    }
                    "kicked" -> {
                        refused = true
                        state.value = "error:kicked"
                    }
                    "presence" -> {
                        val id = m.optString("id")
                        if (id.isNotEmpty()) {
                            if (m.optBoolean("on")) {
                                val isNew = onlineIds.add(id)
                                if (isNew) onPeerUp?.invoke(id)
                            } else {
                                onlineIds.remove(id)
                            }
                        }
                    }
                    "r" -> pending.remove(m.optInt("s"))?.complete(m.optBoolean("ok"))
                    "found" -> finds.remove(m.optInt("rid"))?.complete(if (m.optBoolean("ok")) m else null)
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val b = bytes.toByteArray()
                if (b.size <= 16) return
                val from = Crypto.hex(b.copyOfRange(0, 16))
                onReceive?.invoke(from, b.copyOfRange(16, b.size))
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                closed.complete(Unit)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!authed && !refused) state.value = "error:" + (t.message ?: "net")
                closed.complete(Unit)
            }
        }

        val sock = try {
            client.newWebSocket(Request.Builder().url(u).build(), listener)
        } catch (e: Exception) {
            state.value = "error:bad_url"
            return 2
        }
        ws = sock
        try {
            closed.await()
        } finally {
            authed = false
            onlineIds.clear()
            if (ws === sock) ws = null
            sock.cancel()
            failPending()
        }
        if (state.value == "online") state.value = "connecting"
        return if (refused) 2 else if (everLoggedIn) 1 else 0
    }

    override suspend fun send(peerId: String, data: ByteArray, volatile: Boolean): Boolean {
        val sock = ws ?: return false
        if (!authed || peerId !in onlineIds) return false
        val to = try {
            Crypto.unhex(peerId)
        } catch (e: Exception) {
            return false
        }
        if (to.size != 16) return false
        val s = seq.getAndIncrement()
        val frame = ByteArray(21 + data.size)
        frame[0] = if (volatile) 1 else 0
        frame[1] = (s ushr 24).toByte()
        frame[2] = (s ushr 16).toByte()
        frame[3] = (s ushr 8).toByte()
        frame[4] = s.toByte()
        System.arraycopy(to, 0, frame, 5, 16)
        System.arraycopy(data, 0, frame, 21, data.size)
        val d = CompletableDeferred<Boolean>()
        pending[s] = d
        if (!sock.send(frame.toByteString())) {
            pending.remove(s)
            return false
        }
        val ok = withTimeoutOrNull(10_000) { d.await() }
        pending.remove(s)
        return ok == true
    }

    /** Looks a username up on the server. Returns the JSON reply (id, pub, name, user) or null. */
    suspend fun find(user: String): JSONObject? {
        val sock = ws ?: return null
        if (!authed) return null
        val rid = seq.getAndIncrement()
        val d = CompletableDeferred<JSONObject?>()
        finds[rid] = d
        sock.send(JSONObject().put("t", "find").put("rid", rid).put("user", user).toString())
        val r = withTimeoutOrNull(7_000) { d.await() }
        finds.remove(rid)
        return r
    }
}
