package app.kemo.mesh

import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.SamplerConfig
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import com.google.ai.edge.litertlm.Engine as Lm
import com.google.ai.edge.litertlm.Message as LmMessage

/**
 * Buzz AI without internet: a free model that the person downloads once and that answers on this phone.
 *
 * The model runs in a process of its own ([BrainService]). If a phone has too little memory for it, Android stops that
 * process and the chats stay open.
 */
class Brain(private val ctx: Context, private val models: List<Model> = MODELS) {
    class Model(val kind: String, val url: String, val size: Long, val sha: String)

    var tell: ((JSONObject) -> Unit)? = null // the open screen
    private val main = Handler(Looper.getMainLooper())
    private val dir = File(ctx.filesDir, "brain")
    private val http = OkHttpClient.Builder().readTimeout(40, TimeUnit.SECONDS).build()
    @Volatile private var getting: Model? = null
    private fun file(m: Model) = File(dir, "${m.kind}.litertlm")
    private fun part(m: Model) = File(dir, "${m.kind}.part")
    private val ready get() = models.firstOrNull { file(it).exists() }

    fun state(): JSONObject = obj("ok" to true, "ready" to ready?.kind, "getting" to getting?.kind,
        "list" to JSONArray(models.map { obj("kind" to it.kind, "size" to it.size, "got" to if (file(it).exists()) it.size else part(it).length()) }), "room" to ctx.filesDir.usableSpace, "able" to android.os.Build.SUPPORTED_64_BIT_ABIS.isNotEmpty())

    /** Downloads [kind], from where it stopped last time. Gives an error word, or null when it has begun. */
    fun get(kind: String): String? {
        val m = models.firstOrNull { it.kind == kind } ?: return "bad_request"
        if (getting != null) return null
        if (ctx.filesDir.usableSpace < m.size - part(m).length() + SPARE) return "no_room"
        getting = m
        thread(name = "brain-download") {
            val why = try { load(m) } catch (e: IOException) { Log.w("buzz", "the model stopped arriving", e); "offline" }
            getting = null
            main.post { tell?.invoke(state().put("t", "brain").put("error", why)) }
        }
        return null
    }

    private fun load(m: Model): String? {
        dir.mkdirs()
        val f = part(m)
        var tries = 0
        while (f.length() < m.size) {
            val from = f.length()
            try {
                http.newCall(Request.Builder().url(m.url).header("Range", "bytes=$from-").build()).execute().use { r ->
                    if (r.code != 206 && !(r.code == 200 && from == 0L)) throw IOException("model ${r.code}")
                    RandomAccessFile(f, "rw").use { out ->
                        out.seek(from)
                        val b = ByteArray(128 * 1024)
                        val s = r.body!!.byteStream()
                        var got = from
                        var told = 0L
                        while (true) {
                            if (getting !== m) return null
                            val n = s.read(b)
                            if (n < 0) break
                            out.write(b, 0, n)
                            got += n
                            val now = System.currentTimeMillis()
                            if (now - told > 500) { told = now; val at = got; main.post { tell?.invoke(obj("t" to "brain_got", "kind" to m.kind, "got" to at, "size" to m.size)) } }
                        }
                    }
                }
            } catch (e: IOException) {
                if (getting !== m) return null
                if (f.length() > from) tries = 0
                if (++tries > 5) throw e
                Thread.sleep(3000L * tries)
            }
        }
        // a damaged or changed file must never be opened
        val d = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s -> val b = ByteArray(1 shl 20); while (true) { val n = s.read(b); if (n < 0) break; d.update(b, 0, n) } }
        if (f.length() != m.size || Crypto.hex(d.digest()) != m.sha) { f.delete(); return "damaged" }
        for (x in models) if (x !== m) file(x).delete() // one is enough, and they are large
        return if (f.renameTo(file(m))) null else "damaged"
    }

    fun pause() { getting = null }
    fun drop() { getting = null; hangUp(); dir.listFiles()?.forEach { it.delete() } }

    // ---------- asking ----------
    private class Ask(val id: String, val turns: JSONArray, val done: (JSONObject) -> Unit)
    private var ask: Ask? = null
    private var line: Messenger? = null
    private var wired: ServiceConnection? = null
    private val quit = Runnable { hangUp() }
    private val ear = Messenger(Handler(Looper.getMainLooper()) { m ->
        val a = ask
        if (a != null && m.data.getString("id") == a.id) when (m.what) {
            PART -> tell?.invoke(obj("t" to "brain_part", "id" to a.id, "text" to m.data.getString("text")))
            DONE -> finish(obj("ok" to true, "text" to m.data.getString("text")))
            FAIL -> finish(obj("ok" to false, "error" to "brain_failed"))
        }
        true
    })

    /** [turns] is the talk so far, oldest first. Call on the main thread. */
    fun ask(id: String, turns: JSONArray, done: (JSONObject) -> Unit) {
        val m = ready ?: return done(obj("ok" to false, "error" to "no_brain"))
        if (ask != null) return done(obj("ok" to false, "error" to "ai_busy"))
        ask = Ask(id, turns, done)
        main.removeCallbacks(quit)
        if (line != null) return send(m)
        wired = object : ServiceConnection {
            override fun onServiceConnected(n: ComponentName, b: IBinder) { line = Messenger(b); if (ask != null) send(m) }
            override fun onServiceDisconnected(n: ComponentName) { hangUp(); finish(obj("ok" to false, "error" to "brain_memory")) } // Android took its memory back
        }.also { ctx.bindService(Intent(ctx, BrainService::class.java), it, Context.BIND_AUTO_CREATE) }
    }

    fun hush() { try { line?.send(Message.obtain(null, STOP)) } catch (e: android.os.RemoteException) { Log.w("buzz", "the model is gone", e) } }

    private fun send(m: Model) {
        val a = ask ?: return
        try { line!!.send(Message.obtain(null, ASK).apply { replyTo = ear; data = Bundle().apply { putString("id", a.id); putString("turns", a.turns.toString()); putString("path", file(m).path) } }) }
        catch (e: android.os.RemoteException) { hangUp(); finish(obj("ok" to false, "error" to "brain_memory")) }
    }

    private fun finish(r: JSONObject) {
        val a = ask ?: return
        ask = null
        main.postDelayed(quit, IDLE) // its memory goes back to the phone when nobody asks for a while
        a.done(r)
    }

    private fun hangUp() {
        main.removeCallbacks(quit)
        wired?.let { ctx.unbindService(it) }
        wired = null
        line = null
    }

    companion object {
        const val ASK = 1; const val STOP = 2; const val PART = 3; const val DONE = 4; const val FAIL = 5
        private const val SPARE = 300_000_000L
        private const val IDLE = 120_000L
        // both are free to use and to pass on: Apache 2.0, and the LFM Open License
        val MODELS = listOf(
            Model("smart", "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/c6a1202a829ddd234650c1adaebfa7215c935c8b/gemma-4-E2B-it.litertlm", 2_481_831_936, "3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415"),
            Model("light", "https://huggingface.co/litert-community/LFM2.5-1.2B-Instruct/resolve/67763498b4299e912a83984906c3a7f54e5256ef/LFM2.5-1.2B-Instruct_int4.litertlm", 736_015_744, "e904729a8a8a0160658cb7cd22992e270a0547c05cc45b08c47ece5c0e29425b"),
        )
    }
}

/** Holds the model in memory while it is being asked, away from the chats. */
class BrainService : Service() {
    private val work = Executors.newSingleThreadExecutor()
    private var engine: Lm? = null
    @Volatile private var talk: Conversation? = null
    private val box = Messenger(Handler(Looper.getMainLooper()) { m ->
        when (m.what) {
            Brain.ASK -> { val to = m.replyTo; val d = m.data; work.execute { answer(to, d.getString("id")!!, JSONArray(d.getString("turns")!!), d.getString("path")!!) } }
            Brain.STOP -> talk?.cancelProcess()
        }
        true
    })

    override fun onBind(i: Intent?): IBinder = box.binder
    override fun onDestroy() { super.onDestroy(); android.os.Process.killProcess(android.os.Process.myPid()) } // the surest way to give a few gigabytes back

    private fun answer(to: Messenger, id: String, turns: JSONArray, path: String) {
        fun say(what: Int, text: String) = try { to.send(Message.obtain(null, what).apply { data = Bundle().apply { putString("id", id); putString("text", text) } }) } catch (e: android.os.RemoteException) { Log.w("buzz", "nobody is listening", e) }
        try {
            val e = engine ?: Lm(EngineConfig(modelPath = path, backend = Backend.CPU(), cacheDir = cacheDir.path)).also { it.initialize(); engine = it }
            val l = (0 until turns.length()).map { turns.getJSONObject(it) }
            val before = l.dropLast(1).takeLast(6).map { val t = it.getString("text").take(600); if (it.getString("who") == "me") LmMessage.user(t) else LmMessage.model(t) }
            val said = StringBuilder()
            var told = 0L
            e.createConversation(ConversationConfig(systemInstruction = Contents.of(if (path.contains("light")) PLAIN else RULES), initialMessages = before.dropWhile { it.role != com.google.ai.edge.litertlm.Role.USER },
                samplerConfig = SamplerConfig(topK = 40, topP = 0.9, temperature = 0.5), maxOutputToken = 400)).use { c ->
                talk = c
                val end = java.util.concurrent.CompletableFuture<Throwable?>()
                c.sendMessageAsync(l.last().getString("text").take(2000), object : MessageCallback {
                    override fun onMessage(message: LmMessage) {
                        said.append(message.contents.toString())
                        val now = System.currentTimeMillis()
                        if (now - told > 150) { told = now; say(Brain.PART, said.toString()) }
                    }
                    override fun onDone() { end.complete(null) }
                    override fun onError(throwable: Throwable) { end.complete(throwable) }
                })
                val bad = end.get(4, TimeUnit.MINUTES)
                talk = null
                if (bad != null && said.isBlank()) throw bad
            }
            say(Brain.DONE, said.toString().trim().ifEmpty { "..." })
        } catch (e: Exception) { talk = null; Log.e("buzz", "the model could not answer", e); say(Brain.FAIL, "") }
    }

    private companion object {
        const val PLAIN = "You are Buzz AI, a friendly helper inside the Buzz chat app, working with no internet, so you have no news. Answer in English, shortly and naturally. If you are not sure of a fact, say so."
        const val RULES = "You are Buzz AI, a friendly helper inside the Buzz chat app. You are working on the phone itself, with no internet, so you do not know today's news, prices or weather: say so when asked. " +
            "Answer shortly and naturally, in the language of the last message. For Arabic, or Arabic written in English letters and numbers (Franco, like \"ezayak 3amel eh\"), answer in everyday Egyptian Arabic. If you are not sure of a fact, say that you are not sure."
    }
}
