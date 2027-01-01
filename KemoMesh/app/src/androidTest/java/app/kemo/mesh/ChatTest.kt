package app.kemo.mesh

import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import java.security.MessageDigest
import kotlin.random.Random
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ChatTest {
    private val people = ArrayList<Person>()
    private val tag = Random.nextInt(100_000, 999_999)
    private fun person(name: String, port: Int, targets: List<Int> = emptyList()) = Person("${name}_$tag", port, targets).also { people += it }
    private fun away(name: String, port: Int, targets: List<Int> = emptyList()) = Person.offline("${name}_$tag", port, targets).also { people += it }
    private fun Person.restart(targets: List<Int> = emptyList(), port: Int): Person { stop(); people -= this; return Person(space, port, targets, "ws://127.0.0.1:9/ws").also { people += it } }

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
        val a = person("ann", 47001).signUp()
        var b = person("ben", 47002).signUp()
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
            p.restarted()
            assertTrue(p.read { it.contacts() }.isEmpty())
        }
    }

    /** No server. Announcements reach only one phone, which is what broke the old app. */
    @Test fun editForwardAndSearch() {
        val (a, b) = friends("ed", "it", 47310)
        val id = a.say(b.space, "see you at 5")
        until("the message") { "see you at 5" in b.texts(a.space) }
        a.ok("c" to "edit", "id" to id, "text" to "see you at 6, 100% sure")
        until("the edit") { "see you at 6, 100% sure" in b.texts(a.space) }
        assertTrue(b.read { it.msg(id)!!.edited })
        assertFalse(b.ask("c" to "edit", "id" to id, "text" to "not mine").getBoolean("ok"))
        val found = b.ok("c" to "search", "chat" to b.chat(a.space), "q" to "100%")
        assertEquals(1, found.getJSONArray("msgs").length())
        assertEquals(0, b.ok("c" to "search", "chat" to b.chat(a.space), "q" to "1_0").getJSONArray("msgs").length())
        b.ok("c" to "mute", "chat" to b.chat(a.space), "on" to true)
        assertTrue(b.ok("c" to "boot").getJSONArray("contacts").getJSONObject(0).getBoolean("muted"))
        b.ok("c" to "forward", "id" to id, "chat" to b.chat(a.space))
        until("the forwarded copy") { a.texts(b.space).count { it == "see you at 6, 100% sure" } == 2 }
    }

    @Test fun hotspotWithOneWayDiscovery() {
        val a = away("host", 47101, listOf(47102))
        var b = away("guest", 47102) // announces to nobody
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
        b = Person(b.space, 47102, server = "ws://127.0.0.1:9/ws").also { people += it }
        until("a message sent while the friend was away", 40) { "are you there?" in b.texts(a.space) }
    }

    @Test fun strangersNearbyCannotMessage() {
        val a = away("me", 47201, listOf(47202))
        val s = away("stranger", 47202)
        until("both to see each other") { a.engine.near(s.engine.pub) && s.engine.near(a.engine.pub) }
        // the stranger pretends the friendship exists
        s.read { it.save(Contact("fake", a.engine.pub, null, a.space, "me", "#000000", true)) }
        s.ok("c" to "send", "chat" to "fake", "id" to "intruder", "text" to "hello")
        Thread.sleep(3000)
        assertNull(a.read { it.msg("intruder") })
    }

    @Test fun storageIsEncryptedAndSurvivesRestart() {
        var a = away("disk", 47301, listOf(47302))
        val b = away("disc", 47302)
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

    private fun friends(x: String, y: String, port: Int): Pair<Person, Person> {
        val a = person(x, port).signUp()
        val b = person(y, port + 1).signUp()
        a.ok("c" to "request", "username" to b.space.uppercase())
        until("the request") { b.read { it.requests() }.any { it.user == a.space } }
        b.ok("c" to "accept", "pub" to a.engine.pub)
        until("both to be friends") { a.friend(b.space) != null && b.friend(a.space) != null }
        return a to b
    }

    @Test fun loggingInOnAnotherPhoneBringsTheChatsBack() {
        val (a, b) = friends("Mona", "Tarek", 47401)
        a.say(b.space, "before I log out")
        b.say(a.space, "answer")
        b.ok("c" to "sticker", "chat" to b.chat(a.space), "id" to "stk1", "s" to "yalla")
        val img = Random.nextBytes(20_000)
        val snd = Random.nextBytes(5_000)
        b.ok("c" to "sticker_own", "chat" to b.chat(a.space), "id" to "stk2", "img" to android.util.Base64.encodeToString(img, 2), "snd" to android.util.Base64.encodeToString(snd, 2))
        until("everything to arrive") { a.messages(b.space).map { it.kind }.containsAll(listOf("text", "sticker")) && a.read { it.msg("stk2") } != null && "answer" in a.texts(b.space) }
        assertEquals(img.toList(), a.engine.files.of("stk2").readBytes().toList())
        assertEquals(snd.toList(), a.engine.files.thumb("stk2").readBytes().toList())
        a.ok("c" to "call_log", "chat" to a.chat(b.space), "video" to true, "out" to true, "secs" to 65, "missed" to false)

        a.ok("c" to "logout")
        a.restarted()
        assertTrue(a.read { it.contacts() }.isEmpty())
        assertEquals(false, a.engine.files.of("stk2").exists())
        b.say(a.space, "sent while logged out")

        val phone2 = Person("phone2_$tag", 47410).also { people += it }.connect()
        assertEquals("bad_login", phone2.ask("c" to "login", "email" to a.email, "password" to "wrong password").getString("error"))
        phone2.ok("c" to "login", "email" to a.email.uppercase(), "password" to Person.PASSWORD)
        phone2.restarted()
        until("the chats to come back") { phone2.has("signed_in") }
        until("old and new messages") { phone2.friend(b.space) != null && phone2.texts(b.space).containsAll(listOf("before I log out", "answer", "sent while logged out")) }
        assertEquals(img.toList(), phone2.engine.files.of("stk2").readBytes().toList())
        assertTrue(phone2.messages(b.space).any { it.kind == "call" })
        phone2.say(b.space, "hello from my new phone")
        until("the friend to notice nothing") { "hello from my new phone" in b.texts(a.space) }
        assertEquals(false, b.messages(a.space).any { it.text.contains("encryption key changed") })
    }

    @Test fun recoveryCodeBringsTheAccountBack() {
        val (a, b) = friends("Salwa", "Hady", 47601)
        a.say(b.space, "keep this")
        until("delivery") { "keep this" in b.texts(a.space) }
        val code = a.ok("c" to "recovery_show").getString("code")
        assertNull(Recovery.key(code.dropLast(1) + if (code.last() == '0') "1" else "0"))
        val new = Person("recovered_$tag", 47610).also { people += it }.connect()
        assertFalse(new.ask("c" to "recovery_use", "code" to "1234").getBoolean("ok"))
        new.ok("c" to "recovery_use", "code" to " ${code.uppercase()} ")
        new.restarted()
        until("the chats to come back") { new.has("signed_in") && new.friend(b.space) != null && "keep this" in new.texts(b.space) }
    }

    @Test fun qrCodeMovesTheAccount() {
        val (a, b) = friends("Qamar", "Rami", 47501)
        a.say(b.space, "moving soon")
        until("delivery") { "moving soon" in b.texts(a.space) }
        val qr = a.ok("c" to "qr_show").getString("qr")
        val new = Person("newphone_$tag", 47510).also { people += it }.connect()
        assertEquals(false, new.ask("c" to "qr_use", "qr" to "https://example.com").getBoolean("ok"))
        new.ok("c" to "qr_use", "qr" to qr)
        new.restarted()
        until("the chats on the new phone") { new.has("signed_in") && "moving soon" in new.texts(b.space) }
        until("the old phone to stop") { a.has("replaced") }
        assertEquals(false, b.ask("c" to "qr_use", "qr" to qr).getBoolean("ok")) // works once
    }

    @Test fun profilePhotoAndCallsBetweenNetworks() {
        val (a, b) = friends("Pic", "Eye", 47601)
        val jpg = java.io.ByteArrayOutputStream().also { android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888).compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
        a.ok("c" to "set_photo", "data" to android.util.Base64.encodeToString(jpg, 2))
        until("the photo id") { b.friend(a.space)?.photo != null }
        assertEquals(jpg.toList(), b.engine.photo(b.friend(a.space)!!.photo!!)!!.readBytes().toList())

        // a new photo from the gallery: large, and cut down on the phone
        val big = a.engine.files.of("bigphoto").apply { outputStream().use { android.graphics.Bitmap.createBitmap(3000, 2000, android.graphics.Bitmap.Config.ARGB_8888).apply { eraseColor(-65536) }.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) } }
        val first = b.friend(a.space)!!.photo
        a.engine.offer(Picked("av", big, "me.png", "image/png"))
        a.ok("c" to "set_photo", "token" to "av")
        until("the new photo id") { b.friend(a.space)?.photo.let { it != null && it != first } }
        val saved = b.engine.photo(b.friend(a.space)!!.photo!!)!!.readBytes()
        assertEquals(320, android.graphics.BitmapFactory.decodeByteArray(saved, 0, saved.size).width)

        // two sockets play the call engine; the packets can only travel through the chat server
        until("both online") { listOf(a, b).all { it.ok("c" to "boot").getJSONArray("contacts").getJSONObject(0).getBoolean("on") } }
        val ta = a.ok("c" to "tunnel", "chat" to a.chat(b.space))
        val tb = b.ok("c" to "tunnel", "chat" to b.chat(a.space))
        val sa = java.net.DatagramSocket(0, java.net.InetAddress.getByName(ta.getString("host")))
        val sb = java.net.DatagramSocket(0, java.net.InetAddress.getByName(tb.getString("host")))
        fun java.net.DatagramSocket.to(t: org.json.JSONObject, x: ByteArray) = send(java.net.DatagramPacket(x, x.size, java.net.InetAddress.getByName(t.getString("host")), t.getInt("port")))
        fun java.net.DatagramSocket.next(): ByteArray { soTimeout = 8000; val p = java.net.DatagramPacket(ByteArray(2000), 2000); receive(p); return p.data.copyOf(p.length) }
        sb.to(tb, byteArrayOf(0)); Thread.sleep(400)
        val sent = List(30) { Random.nextBytes(900) }
        for (x in sent) { sa.to(ta, x); Thread.sleep(5) }
        val got = List(30) { sb.next().toList() }
        assertEquals(sent.map { it.toList() }.toSet(), got.toSet())
        sb.to(tb, "back".toByteArray())
        assertTrue((1..2).any { String(sa.next()) == "back" })
        a.ok("c" to "tunnel_close"); b.ok("c" to "tunnel_close"); sa.close(); sb.close()
    }

    /** The admin only adds friends. The members' phones add each other, and deleting leaves nothing behind. */
    @Test fun groups() {
        val (a, b) = friends("Gina", "Gamal", 47701)
        val c = person("Gehad", 47703).signUp()
        a.ok("c" to "request", "username" to c.space)
        until("the request") { c.read { it.requests() }.any { it.user == a.space } }
        c.ok("c" to "accept", "pub" to a.engine.pub)
        until("both to be friends") { a.friend(c.space) != null && c.friend(a.space) != null }
        assertNull(b.friend(c.space))

        val g = a.ok("c" to "group_create", "name" to "Trip", "chats" to org.json.JSONArray(listOf(a.chat(b.space), a.chat(c.space)))).getString("id")
        fun Person.group() = read { it.group(g) }
        fun Person.said() = read { db -> db.messages(g).filter { it.kind == "text" }.map { it.text } }
        fun Person.post(text: String) = java.util.UUID.randomUUID().toString().also { ok("c" to "send", "chat" to g, "id" to it, "text" to text) }
        until("the group to arrive") { b.group() != null && c.group() != null }
        until("the members to be friends") { b.friend(c.space) != null && c.friend(b.space) != null }
        // they only share a group: no private chat appears, and their stories stay with their own friends
        fun Person.viaGroup(who: Person) = read { it.get("via:${who.engine.pub}") } != null
        assertTrue(b.viaGroup(c) && c.viaGroup(b) && !b.viaGroup(a) && !a.viaGroup(b))
        assertTrue(b.messages(c.space).isEmpty())
        b.ok("c" to "story_add", "text" to "for friends", "color" to "#5b3df5")
        until("the story at the friend") { a.ok("c" to "stories").getJSONArray("list").length() == 1 }
        assertEquals(0, c.ok("c" to "stories").getJSONArray("list").length())

        val x = b.post("hi all")
        until("everyone to get it") { "hi all" in a.said() && "hi all" in c.said() }
        until("delivered to all") { b.status(x) == Msg.DELIVERED }
        assertEquals(b.engine.pub, c.read { it.msg(x)!!.sender })
        assertEquals(b.engine.pub, c.events.first { it.optString("t") == "msg" && it.getJSONObject("msg").optString("id") == x }.getJSONObject("msg").getString("by"))
        // what is shown while the app is open goes to the group, not to the private chat with the one who said it
        assertEquals(g, c.events.first { it.optString("t") == "msg" && it.getJSONObject("msg").optString("id") == x }.getString("chat"))
        assertFalse(c.ask("c" to "group_remove", "chat" to g, "pub" to b.engine.pub).getBoolean("ok"))

        // a phone that never got the group gets it from the admin, with what was said since it joined
        c.read { it.dropGroup(g) }
        a.post("anyone there")
        until("the group and its messages to come back") { c.group() != null && "hi all" in c.said() }

        // each loss starts only when everything about the last one has arrived
        fun settled() = until("everyone's old messages") { listOf(a, b).all { x -> c.read { it.get("ghist:$g:${x.engine.pub}") } == "1" } }
        settled()
        // the same when a member who is not an admin speaks first: that member passes the question to the admin
        c.read { it.dropGroup(g) }
        b.post("where did you go")
        until("the group to come back through a member") { c.group() != null && "where did you go" in c.said() }
        settled()
        c.read { it.dropGroup(g) } // and the same member can be asked a second time
        b.post("lost again?")
        until("the group to come back again") { c.group() != null && "lost again?" in c.said() }

        // the admin renames the group, gives it a picture and keeps sending to admins
        a.ok("c" to "group_edit", "chat" to g, "name" to "Trip", "desc" to "friday", "only" to true, "pic" to "aGVsbG8=")
        until("the new settings") { c.group()?.let { it.name == "Trip" && it.only && it.pic == "aGVsbG8=" } == true }
        assertEquals(false, c.ask("c" to "send", "chat" to g, "id" to "nope", "text" to "may I").getBoolean("ok"))
        a.ok("c" to "group_edit", "chat" to g, "only" to false)
        until("everyone to send again") { c.group()?.only == false }

        // a group call travels as signals between members, with a road through the server for each of them
        b.events.clear()
        a.ok("c" to "signal", "chat" to a.chat(b.space), "s" to obj("k" to "gring", "id" to "gcall", "g" to g, "video" to false))
        until("the group call to ring") { b.events.any { it.optString("t") == "signal" && it.getJSONObject("s").optString("g") == g } }
        val one = a.ok("c" to "tunnel", "chat" to a.chat(b.space), "group" to true).getInt("port")
        val two = a.ok("c" to "tunnel", "chat" to a.chat(c.space), "group" to true).getInt("port")
        assertTrue(one != two)
        a.ok("c" to "tunnel_close")

        a.ok("c" to "remove", "id" to x) // the admin deletes someone else's message
        until("it to be gone everywhere") { b.read { it.msg(x) } == null && c.read { it.msg(x) } == null }

        a.ok("c" to "group_admin", "chat" to g, "pub" to b.engine.pub, "on" to true)
        until("a second admin") { b.engine.pub in b.group()!!.admins && b.engine.pub in c.group()!!.admins }
        b.ok("c" to "group_remove", "chat" to g, "pub" to c.engine.pub)
        until("removed") { c.group() == null && a.group()?.members?.size == 2 }

        a.ok("c" to "group_leave", "chat" to g)
        until("the other admin to remain") { b.group()?.members?.size == 1 && b.engine.pub in b.group()!!.admins }
    }

    /** People who already have version 1 must keep their chats when they update. */
    @Test fun storiesGamesAndVanishingMessages() {
        val (a, b) = friends("sto", "ry", 47410)
        fun Person.stories() = ok("c" to "stories").getJSONArray("list")

        a.ok("c" to "story_add", "text" to "good morning", "color" to "#5b3df5")
        until("the story") { b.stories().length() == 1 }
        assertEquals("good morning", b.stories().getJSONObject(0).getString("text"))
        a.ok("c" to "story_remove", "id" to a.stories().getJSONObject(0).getString("id"))
        until("the story to be taken back") { b.stories().length() == 0 }

        a.ok("c" to "game_new", "chat" to a.chat(b.space), "id" to "game1")
        until("the game") { b.read { it.msg("game1") } != null }
        assertFalse(b.ask("c" to "game_move", "id" to "game1", "i" to 0).getBoolean("ok")) // not their turn
        a.ok("c" to "game_move", "id" to "game1", "i" to 4)
        until("the move") { b.read { it.msg("game1")!!.text } == "O----X----" }

        a.ok("c" to "set_ttl", "chat" to a.chat(b.space), "secs" to 3600)
        val id = a.say(b.space, "gone soon")
        until("the timer on both phones") { b.read { it.get("exp:$id") } != null }
        for (p in listOf(a, b)) p.read { db -> db.set("exp:$id", "1|" + db.get("exp:$id")!!.substringAfter('|')); p.engine.sweep() }
        assertNull(a.read { it.msg(id) })
        assertNull(b.read { it.msg(id) })
    }

    @Test fun weeklyScoresAndInvitations() {
        val (a, b) = friends("Win", "Lose", 47470)
        fun Person.week() = ok("c" to "scores").getJSONArray("list").let { l -> (0 until l.length()).map { l.getJSONObject(it) } }.associate { (it.getString("g") + if (it.optBoolean("me")) " me" else " friend") to it.getInt("n") }
        a.ok("c" to "score", "g" to "tower", "top" to 12)
        until("the friend to hear it") { b.week()["tower friend"] == 12 }
        assertFalse(b.messages(a.space).any { it.kind == "note" && "beat your" in it.text }) // they have not played yet, so nobody was beaten
        assertEquals(0, b.ok("c" to "score", "g" to "tower", "top" to 9).getJSONArray("beat").length())
        until("the friend's nine") { a.week()["tower friend"] == 9 }
        a.ok("c" to "score", "g" to "tower", "top" to 15)
        until("fifteen") { b.week()["tower friend"] == 15 }
        assertEquals(a.space, b.ok("c" to "score", "g" to "tower", "top" to 20).getJSONArray("beat").getString(0))
        until("the chat to say who was beaten") { a.messages(b.space).any { it.kind == "note" && it.text.endsWith("beat your score in Sky Tower: 20 to 15") } }
        a.ok("c" to "score", "g" to "tower", "top" to 3) // a worse round changes nothing
        assertEquals(15, a.week()["tower me"])
        repeat(2) { a.ok("c" to "score", "g" to "ludo", "win" to true) }
        until("two wins") { b.week()["ludo friend"] == 2 }
        a.ok("c" to "score", "g" to "nonsense", "top" to 5)
        assertEquals(setOf("tower me", "ludo me", "tower friend"), a.week().keys)
        a.read { it.set("score:tower:me", "1 99") } // an old week is forgotten
        assertNull(a.week()["tower me"])

        val id = java.util.UUID.randomUUID().toString()
        a.ok("c" to "send", "chat" to a.chat(b.space), "id" to id, "text" to "Let's play Ludo!", "play" to obj("id" to "room12345678", "g" to "ludo"))
        until("the invitation") { b.events.any { it.optString("t") == "msg" && it.getJSONObject("msg").optJSONObject("play")?.optString("g") == "ludo" } }
        val bad = a.say(b.space, "plain")
        until("the next message") { b.read { it.msg(bad) } != null }
        assertNull(b.read { it.get("play:$bad") })
    }

    @Test fun buzzAiStoriesWithMusicAndWidgets() {
        val (a, b) = friends("Aya", "Basem", 47430)
        val turns = { t: String -> org.json.JSONArray().put(obj("who" to "me", "text" to t)) }
        val said = a.ok("c" to "ai", "id" to "q1", "turns" to turns("hello"), "mode" to "chat")
        assertEquals("**You said** hello", said.getString("text"))
        val spoken = a.ok("c" to "ai", "id" to "q5", "turns" to turns(""), "mode" to "chat", "voice" to "AAAA")
        assertEquals(listOf("hello from my voice", "**You said** hello from my voice"), listOf(spoken.getString("heard"), spoken.getString("text")))
        val art = a.ok("c" to "ai", "id" to "q2", "turns" to turns("draw a cat"), "mode" to "chat")
        assertEquals("ai_q2", art.getString("image"))
        assertEquals(11, art.getJSONObject("left").getInt("images"))
        val file = a.ok("c" to "ai_use", "id" to "ai_q2")
        a.ok("c" to "media", "chat" to a.chat(b.space), "id" to "art1", "token" to file.getString("token"))
        until("the picture at the friend") { b.read { it.msg("art1") }?.complete == true }
        assertFalse(a.ask("c" to "ai_use", "id" to "../secrets").getBoolean("ok"))
        a.ok("c" to "ai_log", "log" to turns("kept"))
        assertEquals("kept", a.ok("c" to "ai_log").getJSONArray("log").getJSONObject(0).getString("text"))

        fun Person.stories() = ok("c" to "stories").getJSONArray("list")
        val sound = android.util.Base64.encodeToString(ByteArray(90_000) { 7 }, android.util.Base64.NO_WRAP)
        a.ok("c" to "story_add", "text" to "at the sea", "bg" to "ocean", "snd" to sound, "title" to "My voice")
        until("the story with its sound") { b.stories().length() == 1 }
        val s = b.stories().getJSONObject(0)
        assertEquals(listOf("at the sea", "ocean", "My voice", true, false), listOf(s.getString("text"), s.getString("look"), s.getString("title"), s.getBoolean("snd"), s.getBoolean("img")))
        assertEquals(90_000L, b.engine.files.thumb(s.getString("id")).length())
        a.ok("c" to "story_add", "text" to "listen", "song" to "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "title" to "A song")
        a.ok("c" to "story_add", "text" to "bad link", "song" to "https://evil.example/track/1")
        until("the other stories") { b.stories().length() == 3 }
        val songs = (0..2).map { b.stories().getJSONObject(it) }.associate { it.getString("text") to it.str("song") }
        assertEquals("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", songs["listen"])
        assertNull(songs["bad link"])

        assertEquals("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", Songs.clean("https://open.spotify.com/intl-ar/track/4uLU6hMCjMI75M1A2tKUQC?si=abc"))
        assertEquals("https://play.anghami.com/song/1234", Songs.clean("https://play.anghami.com/song/1234?refer=x"))
        assertNull(Songs.clean("https://open.spotify.com/playlist/4uLU6hMCjMI75M1A2tKUQC"))

        // the song list: only what can be heard, each once, and only from Apple's music servers
        val piece = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/5e/df/09/5edf0981/mzaf_17144740537777531434.plus.aac.p.m4a"
        fun track(name: String, url: String?, art: String = "https://is1-ssl.mzstatic.com/image/thumb/Music69/v4/31/dj.jpg/100x100bb.jpg") = obj("trackName" to name, "artistName" to "Amr Diab", "previewUrl" to url, "artworkUrl100" to art)
        val found = Songs.list(obj("results" to org.json.JSONArray(listOf(track("Tamly Maak", piece), track("tamly maak", piece), track("No sound", null), track("Elsewhere", "https://evil.example/a.m4a"), track("Odd cover", piece, "https://evil.example/a.jpg")))))
        assertEquals(listOf("Tamly Maak", "Odd cover"), (0 until found.length()).map { found.getJSONObject(it).getString("name") })
        assertNull(found.getJSONObject(1).str("art"))
        assertEquals(0, Songs.list(obj("results" to null)).length())
        assertTrue(Engine.SONG.matches(piece))
        assertFalse(Engine.SONG.matches("https://evil.example/itunes-assets/aaaaaaaaaaaaaa.m4a"))
        assertEquals("com.anghami" to "https://play.anghami.com/search/%D8%AA%D9%85%D9%84%D9%8A%20%D9%85%D8%B9%D8%A7%D9%83", Songs.app("anghami", "تملي معاك"))
        assertEquals("com.spotify.music" to "https://open.spotify.com/", Songs.app("spotify", ""))
        assertNull(Songs.app("other", "x"))
        a.ok("c" to "story_add", "text" to "a piece", "song" to piece, "title" to "Tamly Maak")
        until("the story with a piece of a song") { (0 until b.stories().length()).any { b.stories().getJSONObject(it).str("song") == piece } }
        val cover = "https://is1-ssl.mzstatic.com/image/thumb/Music69/v4/31/dj.jpg/100x100bb.jpg"
        a.ok("c" to "story_add", "text" to "my part", "song" to piece, "art" to cover, "part" to org.json.JSONArray(listOf(9, 15)), "pin" to org.json.JSONArray(listOf(0.5, 0.3, 1.5)))
        a.ok("c" to "story_add", "text" to "odd part", "song" to piece, "art" to "https://evil.example/a.jpg", "part" to org.json.JSONArray(listOf(9, 400)), "pin" to org.json.JSONArray(listOf(7, 0.3, 1)))
        fun Person.named(t: String) = (0 until stories().length()).map { stories().getJSONObject(it) }.firstOrNull { it.optString("text") == t }
        until("the two stories") { b.named("my part") != null && b.named("odd part") != null }
        b.named("my part")!!.let { assertEquals(listOf(cover, "[9,15]", "[0.5,0.3,1.5]"), listOf(it.str("art"), it.getJSONArray("part").toString(), it.getJSONArray("pin").toString())) }
        b.named("odd part")!!.let { assertTrue(!it.has("art") && !it.has("part") && !it.has("pin")) }

        // what Spotify and Anghami write on a song's own page, and finding the same song among others
        val page = Songs.read("<meta property=\"og:title\" content=\"Nour El Ain &amp; More\"/><meta property=\"og:description\" content=\"Amr Diab \u00b7 song \u00b7 1996\"/><script>{\"duration\":\"PT3M9S\"}</script>")!!
        assertEquals(listOf("Nour El Ain & More", "Amr Diab", 189), listOf(page.name, page.by, page.secs))
        assertNull(Songs.read("<title>nothing</title>"))
        fun hit(name: String, by: String, secs: Int) = obj("trackName" to name, "artistName" to by, "trackTimeMillis" to secs * 1000, "previewUrl" to piece)
        fun same(vararg l: org.json.JSONObject) = Songs.same(Songs.Song("Nour El Ain", "Amr Diab", 189, null), obj("results" to org.json.JSONArray(l.toList())))?.getString("trackName")
        assertEquals("Nour El Ain (Live)", same(hit("Other", "Amr Diab", 100), hit("Nour El Ain (Live)", "Amr Diab", 300)))
        assertEquals("نور العين", same(hit("نور العين", "Amr Diab", 190))) // other letters, but the same singer and length
        assertNull(same(hit("Other", "Amr Diab", 100), hit("Nour El Ain", "Somebody", 90)))
        assertEquals("https://play.anghami.com/song/55", Songs.clean("anghami://song/55"))
        assertTrue(Songs.link("hear this https://open.anghami.com/abc123") && !Songs.link("https://evil.example/open.spotify.com/track/1"))

        // the home screen: what I sent and its state; a locked chat hides its words
        a.say(b.space, "secret plan")
        until("it to arrive") { "secret plan" in b.texts(a.space) }
        val ctx = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
        val shown = a.engine.loop.ask { a.engine.glance() }.get()
        assertEquals("secret plan", shown.getJSONArray("sent").getJSONObject(0).getString("sent"))
        assertEquals(1, b.engine.loop.ask { b.engine.glance() }.get().getJSONArray("chats").length())
        for (kind in listOf("chats", "sent", "friends", "ai")) androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().runOnMainSync { Widgets.view(ctx, kind, shown).apply(ctx, android.widget.FrameLayout(ctx)) }
        val locked = a.chat(b.space)
        a.read { it.set("lock:$locked", "1") }
        assertFalse(a.engine.loop.ask { a.engine.glance() }.get().toString().contains("secret plan"))
    }

    @Test fun peopleWithoutAccountsNeedNoRequest() {
        fun local(name: String, port: Int, other: Int) = Person("${name}_$tag", port, listOf(other), "ws://127.0.0.1:9/ws").also { people += it; it.ok("c" to "local", "name" to name, "color" to "#0f7f8c") }
        val a = local("loa", 47420, 47421)
        val b = local("lob", 47421, 47420)
        fun Person.other() = read { db -> db.contacts().firstOrNull { it.friend } }
        until("both to be in each other's chats") { a.other() != null && b.other() != null }
        val to = a.other()!!.id
        a.ok("c" to "send", "chat" to to, "id" to "near1", "text" to "no request needed")
        until("the message") { b.read { it.msg("near1") } != null }

        a.ok("c" to "game_new", "chat" to to, "id" to "four", "kind" to "c4")
        until("the game") { b.read { it.msg("four") } != null }
        a.ok("c" to "game_move", "id" to "four", "i" to 3)
        until("the move") { b.read { it.msg("four")!!.text } == "4O" + "-".repeat(38) + "X---" }
        a.ok("c" to "game_new", "chat" to to, "id" to "hands", "kind" to "rps")
        until("the second game") { b.read { it.msg("hands") } != null }
        a.ok("c" to "game_move", "id" to "hands", "i" to 0)
        b.ok("c" to "game_move", "id" to "hands", "i" to 2)
        until("both choices") { a.read { it.msg("hands")!!.text } == "Rrs" && b.read { it.msg("hands")!!.text } == "Rsr" }

        a.ok("c" to "unfriend", "chat" to to)
        Thread.sleep(5000)
        assertNull(a.other())

        // no account and no email: logging out just leaves
        b.ok("c" to "logout")
    }

    @Test fun oldDatabaseIsUpgraded() {
        val ctx = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext
        val key = ByteArray(32) { 7 }
        val f = ctx.getDatabasePath("v1_$tag.db").apply { parentFile!!.mkdirs() }
        net.zetetic.database.sqlcipher.SQLiteDatabase.openOrCreateDatabase(f, ("x'" + Crypto.hex(key) + "'").toByteArray(), null, null, null).use { db ->
            for (q in listOf("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
                "CREATE TABLE contacts (id TEXT PRIMARY KEY, pub TEXT NOT NULL UNIQUE, uid TEXT UNIQUE, user TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, friend INTEGER NOT NULL, created INTEGER NOT NULL)",
                "CREATE TABLE messages (id TEXT PRIMARY KEY, chat TEXT NOT NULL, mine INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL, path TEXT, got INTEGER NOT NULL, dur INTEGER NOT NULL, levels TEXT, quote TEXT, at INTEGER NOT NULL, status INTEGER NOT NULL, reaction TEXT, unread INTEGER NOT NULL)",
                "INSERT INTO messages VALUES ('m', 'c', 1, 'text', 'kept', '', 0, '', NULL, 0, 0, NULL, NULL, 1, 2, NULL, 0)",
                "INSERT INTO contacts VALUES ('c', 'p', 'u', 'old', 'Old Friend', '#000000', 1, 1)", "PRAGMA user_version = 1")) db.execSQL(q)
        }
        Db(ctx, "v1_$tag", key).use { db ->
            assertEquals("Old Friend", db.contact("c")!!.name)
            assertEquals("kept", db.msg("m")!!.text)
            assertNull(db.msg("m")!!.sender)
            db.edit("m", "changed")
            assertTrue(db.msg("m")!!.edited)
            db.save(db.contact("c")!!.copy(photo = "0".repeat(32)))
            assertEquals("0".repeat(32), db.contact("c")!!.photo)
        }
    }

    @Test fun updatesAreOfferedOnlyWhenNewer() {
        val j = """{"tag_name":"v120","body":"New","assets":[{"name":"Buzz.apk","browser_download_url":"https://x/Buzz.apk","size":5}]}"""
        assertEquals(120, Updates.parse(j, 119)!!.code)
        assertNull(Updates.parse(j, 120))
        assertNull(Updates.parse(j.replace("Buzz.apk\",\"b", "notes.txt\",\"b"), 1))
        assertNull(Updates.parse(j.replace("v120", "beta"), 1))
    }
}
