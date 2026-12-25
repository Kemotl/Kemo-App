package app.kemo.mesh

import androidx.test.platform.app.InstrumentationRegistry
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** A real engine with its own storage, keys and connections, driven like the screen drives it. */
class Person(val space: String, private val port: Int, private val targets: List<Int> = emptyList(), server: String = BuildConfig.SERVER) {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    val events = ConcurrentLinkedQueue<JSONObject>()
    val engine = Engine(ctx, space, server, lanPort = port, lanTargets = targets.map { InetSocketAddress("127.0.0.1", it) }).also { e -> e.screen = { events += it }; e.start() }

    fun ask(vararg p: Pair<String, Any?>): JSONObject =
        CompletableFuture<JSONObject>().also { f -> engine.command(obj(*p)) { f.complete(it) } }.get(15, TimeUnit.SECONDS)

    fun ok(vararg p: Pair<String, Any?>): JSONObject = ask(*p).also { check(it.getBoolean("ok")) { "$space: ${p.toMap()} -> $it" } }

    fun signUp(online: Boolean): Person {
        if (online) until("server connection") { ask("c" to "check", "username" to space).optBoolean("ok") }
        ok("c" to "signup", "username" to space, "name" to space, "color" to "#0f7f8c", "online" to online)
        return this
    }

    fun <T> read(f: (Db) -> T): T = engine.loop.ask { f(engine.db) }.get(10, TimeUnit.SECONDS)
    fun friend(name: String) = read { db -> db.contacts().firstOrNull { it.user == name && it.friend } }
    fun chat(name: String) = friend(name)!!.id
    fun messages(name: String) = chat(name).let { c -> read { it.messages(c) } } // look the chat up first: read() must not wait on itself
    fun texts(name: String) = messages(name).filter { it.kind == "text" }.map { it.text }
    fun say(to: String, text: String) = UUID.randomUUID().toString().also { ok("c" to "send", "chat" to chat(to), "id" to it, "text" to text) }
    fun status(id: String) = read { it.msg(id)?.status }
    fun stop() = engine.stop()
}

fun until(what: String, seconds: Int = 45, f: () -> Boolean) {
    val end = System.currentTimeMillis() + seconds * 1000
    while (!f()) {
        check(System.currentTimeMillis() < end) { "waited $seconds s for: $what" }
        Thread.sleep(60)
    }
}
