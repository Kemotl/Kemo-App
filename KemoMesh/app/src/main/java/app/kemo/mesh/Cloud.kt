package app.kemo.mesh

import android.util.Base64
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject

/** The connection to the chat server (KemoMesh/cloud). All callbacks and calls happen on the engine's thread. */
class Cloud(private val url: String, private val me: Crypto.KeyPair, private val loop: Loop, private val on: Events) {
    interface Events {
        fun cloudState(online: Boolean)
        /** The key is proven but has no account yet. */
        fun cloudNew()
        fun cloudEvent(m: JSONObject)
        /** The account was opened on another phone, so this one must stop. */
        fun cloudReplaced()
        fun cloudPart(i: Int, n: Int, part: ByteArray)
        /** What Buzz AI said, or why it could not. */
        fun cloudAi(id: String, head: JSONObject, body: ByteArray)
        fun cloudFrame(live: Boolean, from: String, id: String, at: Long, sealed: ByteArray)
    }

    private val http = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(25, TimeUnit.SECONDS).build()
    private var ws: WebSocket? = null
    private var wanted = false
    private var backoff = 1000L
    private var retry: Loop.Timer? = null
    var ready = false; private set       // signed in to an account
    var proven = false; private set      // key accepted; may still need to register
    var mail = false; private set        // this server proves email addresses with a code
    var google = false; private set      // this server has Google sign-in

    fun start() { wanted = true; connect() }

    fun stop() {
        wanted = false
        retry?.cancel()
        drop()
        http.dispatcher.executorService.shutdown()
    }

    /** The phone's network changed: do not wait out the pause. */
    fun nudge() {
        if (!wanted || ready) return
        backoff = 1000
        retry?.cancel()
        drop()
        connect()
    }

    private fun drop() {
        val old = ws
        ws = null
        proven = false
        if (ready) { ready = false; on.cloudState(false) }
        old?.cancel()
    }

    private fun connect() {
        if (!wanted || ws != null) return
        ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) = loop.post { if (webSocket === ws) text(JSONObject(text)) }
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = loop.post { if (webSocket === ws) frame(bytes.toByteArray()) }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = loop.post { lost(webSocket, reason == "replaced") }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = loop.post { lost(webSocket, false) }
        })
    }

    private fun lost(s: WebSocket, replaced: Boolean) {
        if (s !== ws) return
        drop()
        if (!wanted) return
        if (replaced) { wanted = false; return on.cloudReplaced() }
        val wait = backoff + (Math.random() * 500).toLong()
        backoff = minOf(backoff * 2, 60_000)
        retry = loop.later(wait) { connect() }
    }

    private fun text(m: JSONObject) {
        when (m.optString("t")) {
            "challenge" -> {
                mail = m.optBoolean("mail")
                google = m.str("google") != null
                val tag = Crypto.authTag(me.priv, Base64.decode(m.getString("spub"), Base64.NO_WRAP), m.getString("nonce"))
                command(obj("t" to "hello", "pub" to Base64.encodeToString(me.pub, Base64.NO_WRAP), "tag" to tag))
            }
            "new" -> { proven = true; backoff = 1000; on.cloudNew() }
            "welcome" -> {
                proven = true
                ready = true
                backoff = 1000
                on.cloudEvent(m)
                on.cloudState(true)
            }
            else -> on.cloudEvent(m)
        }
    }

    private fun frame(b: ByteArray) {
        val buf = ByteBuffer.wrap(b)
        val type = buf.get().toInt()
        val h = JSONObject(String(ByteArray(buf.short.toInt() and 0xffff).also { buf.get(it) }))
        val body = ByteArray(buf.remaining()).also { buf.get(it) }
        if (type == BACKUP) on.cloudPart(h.getInt("i"), h.getInt("n"), body)
        else if (type == AI) on.cloudAi(h.getString("id"), h, body)
        else on.cloudFrame(type == LIVE, h.getString("from"), h.getString("id"), h.optLong("at", System.currentTimeMillis()), body)
    }

    fun command(m: JSONObject): Boolean = ws?.send(m.toString()) ?: false

    fun message(to: String, id: String, sealed: ByteArray) = send(MESSAGE, to, id, sealed)
    fun live(to: String, id: String, sealed: ByteArray) = send(LIVE, to, id, sealed)

    fun part(i: Int, n: Int, body: ByteArray) = send(BACKUP, obj("i" to i, "n" to n), body)
    fun photo(jpg: ByteArray) = send(PHOTO, obj(), jpg)
    fun ask(id: String, question: ByteArray) = send(AI, obj("id" to id), question)
    /** Bytes not yet handed to the network; a slow line shows up here first. */
    val waiting: Long get() = ws?.queueSize() ?: 0

    private fun send(type: Int, to: String, id: String, sealed: ByteArray) = send(type, obj("to" to to, "id" to id), sealed)

    private fun send(type: Int, header: JSONObject, sealed: ByteArray): Boolean {
        val s = ws ?: return false
        if (!ready) return false
        val h = header.toString().toByteArray()
        return s.send(ByteBuffer.allocate(3 + h.size + sealed.size).put(type.toByte()).putShort(h.size.toShort()).put(h).put(sealed).array().toByteString())
    }

    private companion object {
        const val MESSAGE = 1
        const val LIVE = 2
        const val BACKUP = 3
        const val PHOTO = 4
        const val AI = 5
    }
}
