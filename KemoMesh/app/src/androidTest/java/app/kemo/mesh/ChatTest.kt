package app.kemo.mesh

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import java.security.MessageDigest
import kotlin.random.Random
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ChatTest {
    private val people = ArrayList<Person>()
    private val tag = Random.nextInt(100_000, 999_999)
    private fun person(name: String, port: Int, targets: List<Int> = emptyList()) = Person("${name}_$tag", port, targets).also { people += it }
    private fun Person.restart(targets: List<Int> = emptyList(), port: Int): Person { stop(); people -= this; return Person(space, port, targets).also { people += it } }

    @After fun close() = people.forEach { it.stop() }

    private fun sha(f: File) = MessageDigest.getInstance("SHA-256").digest(f.readBytes()).toList()

    private fun sendFile(a: Person, b: Person, size: Int) {
        val f = a.engine.files.of("pick$size").apply { writeBytes(Random.nextBytes(size)) }
        val want = sha(f)
        a.engine.offer(Picked("tok$size", f, "../../evil name.bin", "application/octet-stream"))
        a.ok("c" to "media", "chat" to a.chat(b.space), "id" to "file$size", "token" to "tok$size")
        until("a file of $size bytes", 60) { b.read { it.msg("file$size") }?.complete == true }
        assertEquals(want, sha(b.engine.files.of("file$size")))
    }

    @Test fun online() {
        val a = person("ann", 47001).signUp(true)
        var b = person("ben", 47002).signUp(true)
        a.ok("c" to "request", "username" to b.space)
        until("the request") { b.read { it.requests() }.any { it.user == a.space } }
        assertNull(a.friend(b.space))
        b.ok("c" to "accept", "pub" to a.engine.pub)
        until("both to be friends") { a.friend(b.space) != null && b.friend(a.space) != null }

        val hi = a.say(b.space, "Hi! أهلا")
        until("the message") { b.texts(a.space) == listOf("Hi! أهلا") }
        until("delivered ticks") { a.status(hi) == Msg.DELIVERED }
        b.ok("c" to "open", "chat" to b.chat(a.space)); b.engine.visible = true
        until("read ticks") { a.status(hi) == Msg.READ }

        a.ok("c" to "react", "chat" to a.chat(b.space), "id" to hi, "r" to "🔥")
        until("the reaction") { b.read { it.msg(hi) }?.reaction == "🔥" }

        sendFile(a, b, 60_000)      // travels inside the message
        sendFile(a, b, 3_000_000)   // fetched in pieces

        b.stop(); people -= b
        val later = (1..5).map { a.say(b.space, "offline $it") }
        until("the server to hold them") { later.all { a.status(it) == Msg.SENT } }
        b = Person(b.space, 47002).also { people += it }
        until("messages sent while away") { b.texts(a.space).takeLast(5) == (1..5).map { "offline $it" } }

        a.ok("c" to "remove", "id" to later[0])
        until("delete for both") { b.read { it.msg(later[0]) } == null }

        b.ok("c" to "unfriend", "chat" to b.chat(a.space))
        until("no longer friends") { a.friend(b.space) == null }
        for (p in listOf(a, b)) {
            assertEquals(false, p.ask("c" to "delete_account", "username" to "wrong").getBoolean("ok"))
            p.ok("c" to "delete_account", "username" to p.space)
        }
    }

    /** No server. Announcements reach only one phone, which is what broke the old app. */
    @Test fun hotspotWithOneWayDiscovery() {
        val a = person("host", 47101, listOf(47102)).signUp(false)
        var b = person("guest", 47102).signUp(false) // announces to nobody
        until("both to see each other") { a.engine.near(b.engine.pub) && b.engine.near(a.engine.pub) }
        b.ok("c" to "request", "pub" to a.engine.pub)
        until("the request") { a.read { it.requests() }.any { it.user == b.space } }
        a.ok("c" to "accept", "pub" to b.engine.pub)
        until("both to be friends") { a.friend(b.space) != null && b.friend(a.space) != null }
        val x = a.say(b.space, "from host")
        val y = b.say(a.space, "from guest")
        until("messages both ways") { "from host" in b.texts(a.space) && "from guest" in a.texts(b.space) }
        until("ticks both ways") { a.status(x) == Msg.DELIVERED && b.status(y) == Msg.DELIVERED }
        for (bad in listOf(obj("t" to "text", "id" to "bad"), obj("t" to "media", "id" to "../../x"), obj("t" to "read"), obj("t" to "want", "id" to x))) {
            val chat = b.chat(a.space)
            b.read { it.queue("bad${bad.hashCode()}", chat, Packet(bad).bytes()) }
        }
        b.say(a.space, "still fine")
        until("a message after broken ones") { "still fine" in a.texts(b.space) }
        sendFile(b, a, 5_000_000)

        b.stop(); people -= b
        a.say(b.space, "are you there?")
        Thread.sleep(1500)
        b = Person(b.space, 47102).also { people += it }
        until("a message sent while the friend was away", 40) { "are you there?" in b.texts(a.space) }
    }

    @Test fun strangersNearbyCannotMessage() {
        val a = person("me", 47201, listOf(47202)).signUp(false)
        val s = person("stranger", 47202).signUp(false)
        until("both to see each other") { a.engine.near(s.engine.pub) && s.engine.near(a.engine.pub) }
        // the stranger pretends the friendship exists
        s.read { it.save(Contact("fake", a.engine.pub, null, a.space, "me", "#000000", true)) }
        s.ok("c" to "send", "chat" to "fake", "id" to "intruder", "text" to "hello")
        Thread.sleep(3000)
        assertNull(a.read { it.msg("intruder") })
    }

    @Test fun storageIsEncryptedAndSurvivesRestart() {
        var a = person("disk", 47301, listOf(47302)).signUp(false)
        val b = person("disc", 47302).signUp(false)
        until("both to see each other") { a.engine.near(b.engine.pub) && b.engine.near(a.engine.pub) }
        a.ok("c" to "request", "pub" to b.engine.pub)
        until("the request") { b.read { it.requests() }.isNotEmpty() }
        b.ok("c" to "accept", "pub" to a.engine.pub)
        until("friends") { a.friend(b.space) != null }
        a.say(b.space, "SECRET-WORDS")
        val pub = a.engine.pub
        a = a.restart(port = 47301)
        assertEquals(pub, a.engine.pub)
        assertTrue("SECRET-WORDS" in a.texts(b.space))
        val dir = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext.getDatabasePath("${a.space}.db").parentFile!!
        val raw = dir.listFiles()!!.filter { it.name.startsWith(a.space) }.joinToString("") { String(it.readBytes(), Charsets.ISO_8859_1) }
        assertTrue(raw.isNotEmpty())
        assertEquals(false, "SECRET-WORDS" in raw)
        assertEquals(false, raw.startsWith("SQLite format 3"))
    }

    @Test fun updatesAreOfferedOnlyWhenNewer() {
        val j = """{"tag_name":"v120","body":"New","assets":[{"name":"Buzz.apk","browser_download_url":"https://x/Buzz.apk","size":5}]}"""
        assertEquals(120, Updates.parse(j, 119)!!.code)
        assertNull(Updates.parse(j, 120))
        assertNull(Updates.parse(j.replace("Buzz.apk\",\"b", "notes.txt\",\"b"), 1))
        assertNull(Updates.parse(j.replace("v120", "beta"), 1))
    }
}
