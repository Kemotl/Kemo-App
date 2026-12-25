package app.kemo.mesh

import android.content.Context
import android.util.Base64
import android.util.Log
import java.io.RandomAccessFile
import java.net.InetAddress
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/** Everything the app does. The screen only shows it, so chats keep working while the app is closed. */
class Engine(
    private val ctx: Context,
    space: String = "main",
    server: String = Config.SERVER,
    private val alerts: Alerts? = null,
    lanPort: Int = Lan.PORT,
    lanTargets: List<java.net.InetSocketAddress>? = null
) : Cloud.Events {

    /** What the system shows outside the app. */
    interface Alerts {
        fun message(c: Contact, unread: List<Msg>)
        fun clear(chat: String)
        fun request(name: String)
        fun ring(c: Contact, video: Boolean)
        fun stopRinging()
    }

    val loop = Loop("engine-$space")
    private val secrets = Secrets(ctx, space)
    private val key = secrets.identity
    val pub: String = Base64.encodeToString(key.pub, Base64.NO_WRAP)
    val db = Db(ctx, space, secrets.database)
    val files = Files(ctx, space)
    private val cloud = Cloud(server, key, loop, this)
    private val lan = Lan(ctx, pub, ::myProfile, lanPort, lanTargets, { loop.post { peersChanged() } }, ::lanFrame)
    private val senders = ConcurrentHashMap<String, ExecutorService>() // one per friend, so pieces stay in order
    private val picked = ConcurrentHashMap<String, Picked>()

    @Volatile private var me: Profile? = null
    private var online = false
    private val present = HashSet<String>()          // server ids that are online
    private val sending = HashSet<String>()          // message ids on their way over the local network
    private val acks = HashMap<String, MutableList<String>>()
    private val pulls = HashMap<String, Long>()      // incoming file -> last progress
    private val replies = HashMap<String, (JSONObject) -> Unit>() // server commands waiting for an answer
    private var nearIds = emptySet<String>()

    @Volatile var screen: ((JSONObject) -> Unit)? = null
    @Volatile var visible = false
        set(v) { field = v; lan.fast = v; if (v) loop.post { cloud.nudge(); openChat?.let { read(it) } } }
    private var openChat: String? = null

    fun start() = loop.post {
        db.get("me")?.let { val j = JSONObject(it); me = Profile(pub, j.getString("user"), j.getString("name"), j.getString("color")) }
        db.forgetOldSeen()
        if (me != null) connect()
        loop.every(4000) { pump(); pull() }
    }

    fun stop() {
        lan.stop()
        loop.ask { cloud.stop() }.get(5, TimeUnit.SECONDS)
        senders.values.forEach { it.shutdownNow() }
        loop.stop()
        db.close()
    }

    fun near(pub: String) = lan.sees(pub)
    fun networkChanged() = loop.post { cloud.nudge() }

    private var connected = false
    private fun connect() {
        if (connected) return
        connected = true
        lan.start()
        if (db.get("online") == "1") cloud.start()
    }

    private fun myProfile() = me
    private fun tell(vararg p: Pair<String, Any?>) { screen?.invoke(obj(*p)) }

    // ---------- commands from the screen ----------
    fun command(m: JSONObject, answer: (JSONObject) -> Unit) = loop.post {
        fun ok(vararg p: Pair<String, Any?>) = answer(obj("ok" to true, *p))
        fun no(why: String) = answer(obj("ok" to false, "error" to why))
        val chat = m.str("chat")
        when (m.optString("c")) {
            "boot" -> ok("me" to me?.let { person(it) }, "cloud" to online, "hasOnline" to (db.get("online") == "1"), "contacts" to JSONArray(db.contacts().filter { it.friend }.map { contact(it, true) }),
                "requests" to JSONArray(db.requests().filter { it.incoming }.map { request(it) }), "sent" to JSONArray(db.requests().filter { !it.incoming }.map { it.user }), "peers" to peersJson(), "calls" to JSONArray(db.get("calls") ?: "[]"))
            "check" -> if (startCloud()) server(obj("t" to "check", "username" to m.getString("username")), "check", answer) else no("connecting")
            "signup" -> signup(m, answer)
            "find" -> server(obj("t" to "find", "username" to m.getString("username")), "found", answer)
            "request" -> askFriend(m, answer)
            "accept" -> accept(m.getString("pub"), answer)
            "decline" -> {
                db.requests().firstOrNull { it.pub == m.getString("pub") }?.let { r -> if (!r.lan && r.uid != null) cloud.command(obj("t" to "decline", "id" to r.uid)) }
                db.dropRequest(m.getString("pub")); ok()
            }
            "unfriend", "block" -> {
                val c = db.contact(chat!!)
                if (c != null) {
                    c.uid?.let { cloud.command(obj("t" to if (m.getString("c") == "block") "block" else "remove", "id" to it)) }
                    unfriend(c)
                }
                ok()
            }
            "send" -> { send(chat!!, m.getString("id"), m.getString("text"), m.optJSONObject("q")); ok() }
            "media" -> { media(chat!!, m.getString("id"), picked.remove(m.getString("token")) ?: return@post no("The file is no longer available")); ok() }
            "voice" -> {
                val f = files.of(m.getString("id"))
                f.writeBytes(Base64.decode(m.getString("data"), Base64.DEFAULT))
                file(Msg(m.getString("id"), chat!!, true, "voice", name = "Voice message", size = f.length(), mime = m.getString("mime"), path = f.path, got = f.length(), dur = m.getInt("dur"), levels = m.getJSONArray("lv").toString()))
                ok()
            }
            "react" -> {
                val id = m.getString("id")
                db.reaction(id, m.str("r"))
                queue(chat!!, obj("t" to "react", "id" to id, "r" to m.str("r")))
                ok()
            }
            "remove" -> {
                val old = db.msg(m.getString("id"))
                if (old != null) {
                    db.delete(old.id); db.done(old.id); db.firstTime(old.id); files.delete(old.id)
                    if (old.mine) queue(old.chat, obj("t" to "remove", "id" to old.id))
                }
                ok()
            }
            "open" -> { openChat = chat; if (chat != null) read(chat); ok() }
            "older" -> ok("msgs" to JSONArray(db.messages(chat!!, m.getLong("before")).map { message(it) }))
            "typing" -> { live(chat!!, Packet(obj("t" to "typing", "on" to m.getBoolean("on")))); ok() }
            "signal" -> { live(chat!!, Packet(obj("t" to "call", "s" to m.getJSONObject("s")))); ok() }
            "quiet" -> { alerts?.stopRinging(); ok() }
            "calls" -> { db.set("calls", m.getJSONArray("list").toString()); ok() }
            "delete_account" -> {
                val u = me?.user
                if (m.getString("username") != u) no("That is not your username")
                else if (db.get("online") != "1") { wipe(); ok() }
                else server(obj("t" to "delete_account", "username" to u), "deleted") { r -> if (r.optBoolean("ok")) wipe(); answer(r) }
            }
            else -> no("unknown command")
        }
    }

    fun offer(p: Picked) { picked[p.token] = p }

    private fun startCloud(): Boolean { if (!cloud.proven) cloud.start(); return cloud.proven }

    private fun wipe() {
        me = null
        db.wipe()
        files.wipe()
        present.clear()
    }

    private fun signup(m: JSONObject, answer: (JSONObject) -> Unit) {
        val p = Profile(pub, m.getString("username"), m.getString("name").ifBlank { m.getString("username") }.take(30), Lan.color(m.getString("color")))
        fun save(p: Profile, isOnline: Boolean) {
            db.set("me", person(p).toString())
            db.set("online", if (isOnline) "1" else "0")
            me = p
            connect()
            answer(obj("ok" to true, "me" to person(p)))
        }
        if (!m.getBoolean("online")) return save(p, false)
        if (!startCloud()) return answer(obj("ok" to false, "error" to "connecting"))
        server(obj("t" to "register", "username" to p.user, "name" to p.name, "color" to p.color, "proof" to obj("kind" to "device")), "welcome") { r ->
            if (!r.optBoolean("ok")) return@server answer(r)
            val a = r.getJSONObject("me")
            save(Profile(pub, a.getString("username"), a.getString("name"), a.getString("color")), true)
        }
    }

    // ---------- server ----------
    private fun server(m: JSONObject, expect: String, answer: (JSONObject) -> Unit) {
        if (!cloud.proven) return answer(obj("ok" to false, "error" to "offline"))
        val done = { r: JSONObject -> replies.remove(expect); answer(r) }
        replies[expect] = done
        cloud.command(m)
        loop.later(8000) { if (replies[expect] === done) done(obj("ok" to false, "error" to "offline")) }
    }

    override fun cloudState(online: Boolean) {
        this.online = online
        if (!online) present.clear()
        tell("t" to "cloud", "on" to online)
        contactsChanged()
        if (online) { db.resendAll(); pump(); pull() }
    }

    override fun cloudNew() {
        // This phone has a profile, but the server does not know its key: the account was deleted there.
        if (me != null && db.get("online") == "1") tell("t" to "account_gone")
        tell("t" to "proven")
    }

    override fun cloudEvent(m: JSONObject) {
        when (val t = m.getString("t")) {
            "welcome" -> { welcome(m); reply("welcome", m) }
            "check", "found", "requested", "deleted" -> reply(t, m)
            "error" -> replies.keys.firstOrNull()?.let { k -> replies[k]?.invoke(obj("ok" to false, "error" to m.getString("code"))) }
            "stored" -> { db.stored(m.getString("id")); status(m.getString("id"), Msg.SENT) }
            "delivered" -> delivered(m.getString("id"))
            "send_error" -> if (m.getString("code") != "mailbox_full") { db.done(m.getString("id")); db.failed(m.getString("id")); tell("t" to "status", "id" to m.getString("id"), "st" to Msg.FAILED) }
            "presence" -> { val id = m.getString("id"); if (m.getBoolean("on")) present += id else present -= id; contactsChanged(); if (m.getBoolean("on")) pull() }
            "request" -> {
                val u = m.getJSONObject("user")
                val r = Request(u.getString("pub"), u.getString("id"), u.getString("username"), u.getString("name"), u.getString("color"), incoming = true, lan = false)
                db.save(r)
                tell("t" to "request", "user" to request(r))
                if (!visible) alerts?.request(r.name)
            }
            "friend" -> friend(m.getJSONObject("user"), true)
            "removed" -> db.byUid(m.getString("id"))?.let { unfriend(it) }
            "key_changed" -> db.byUid(m.getString("id"))?.let { keyChanged(it, m.getString("pub")) }
        }
    }

    private fun reply(t: String, m: JSONObject) { replies[t]?.invoke(m.put("ok", true)) }

    private fun welcome(m: JSONObject) {
        present.clear()
        val fs = m.getJSONArray("friends")
        val ids = (0 until fs.length()).map { fs.getJSONObject(it) }.onEach { friend(it, false) }.map { it.getString("id") }.toSet()
        db.contacts().filter { it.friend && it.uid != null && it.uid !in ids }.forEach { unfriend(it) }
        db.dropOnlineRequests()
        val rs = m.getJSONArray("requests")
        for (i in 0 until rs.length()) rs.getJSONObject(i).let { u ->
            val r = Request(u.getString("pub"), u.getString("id"), u.getString("username"), u.getString("name"), u.getString("color"), incoming = true, lan = false)
            db.save(r)
            tell("t" to "request", "user" to request(r), "quiet" to true)
        }
    }

    private fun friend(u: JSONObject, isNew: Boolean) {
        val uid = u.getString("id")
        val p = u.getString("pub")
        if (u.optBoolean("on")) present += uid
        val known = db.byUid(uid) ?: db.byPub(p)
        if (known != null && known.pub != p) keyChanged(known, p)
        befriend(known?.id, p, uid, u.getString("username"), u.getString("name"), u.getString("color"), isNew)
    }

    private fun befriend(id: String?, p: String, uid: String?, user: String, name: String, color: String, isNew: Boolean) {
        val before = id?.let { db.contact(it) }
        val c = Contact(id ?: Crypto.idOf(Base64.decode(p, Base64.NO_WRAP)), p, uid ?: before?.uid, user, name, Lan.color(color), true)
        db.save(c)
        db.dropRequest(p)
        if (before?.friend != true) note(c, "You and $name are friends now. Say hi!")
        tell("t" to "friend", "contact" to contact(c, true), "new" to (isNew && before?.friend != true))
    }

    private fun note(c: Contact, text: String) {
        val n = Msg(UUID.randomUUID().toString(), c.id, false, "note", text, status = Msg.READ)
        db.add(n)
        tell("t" to "msg", "chat" to c.id, "msg" to message(n))
    }

    private fun unfriend(c: Contact) {
        db.save(c.copy(friend = false, uid = null))
        c.uid?.let { present -= it }
        tell("t" to "unfriend", "chat" to c.id)
    }

    private fun keyChanged(c: Contact, p: String) {
        db.save(c.copy(pub = p))
        db.resend(c.id)
        note(c, "${c.name} is using a new phone, so the encryption key changed.")
        pump()
    }

    private fun askFriend(m: JSONObject, answer: (JSONObject) -> Unit) {
        val near = m.str("pub")
        if (near == null) {
            server(obj("t" to "request", "username" to m.getString("username")), "requested") { r ->
                if (r.optBoolean("ok")) r.getJSONObject("user").let { db.save(Request(it.getString("pub"), it.getString("id"), it.getString("username"), it.getString("name"), it.getString("color"), incoming = false, lan = false)) }
                answer(r)
            }
            return
        }
        val p = lan.peers().firstOrNull { it.profile.pub == near }?.profile ?: return answer(obj("ok" to false, "error" to "offline"))
        db.save(Request(p.pub, null, p.user, p.name, p.color, incoming = false, lan = true))
        lanLive(p.pub, Packet(obj("t" to "ask", "me" to person(me!!)))) { sent -> answer(obj("ok" to sent, "error" to if (sent) null else "offline")) }
    }

    private fun accept(p: String, answer: (JSONObject) -> Unit) {
        val r = db.requests().firstOrNull { it.pub == p && it.incoming } ?: return answer(obj("ok" to false, "error" to "no_request"))
        if (!r.lan) {
            val sent = cloud.command(obj("t" to "accept", "id" to r.uid)) && online
            return answer(obj("ok" to sent, "error" to if (sent) null else "offline"))
        }
        lanLive(p, Packet(obj("t" to "yes", "me" to person(me!!)))) { sent ->
            if (sent) befriend(db.byPub(p)?.id, p, null, r.user, r.name, r.color, true)
            answer(obj("ok" to sent, "error" to if (sent) null else "offline"))
        }
    }

    // ---------- sending ----------
    fun send(chat: String, id: String, text: String, quote: JSONObject?) {
        require(validId(id))
        db.transaction {
            db.add(Msg(id, chat, true, "text", text.take(20_000), quote = quote?.toString()))
            queue(chat, obj("t" to "text", "id" to id, "text" to text.take(20_000), "q" to quote, "at" to System.currentTimeMillis()), id = id)
        }
    }

    private fun media(chat: String, id: String, p: Picked) {
        require(validId(id))
        val f = files.of(id)
        check(p.file.renameTo(f)) { "could not keep ${p.name}" }
        val kind = if (p.mime.startsWith("image/") || p.mime.startsWith("video/")) "photo" else "file"
        file(Msg(id, chat, true, kind, name = p.name, size = f.length(), mime = p.mime, path = f.path))
    }

    /** Small things travel inside the message, so they reach friends who are offline. Large ones are fetched piece by piece. */
    private fun file(m: Msg) {
        val f = files.of(m.id)
        val inline = m.size <= INLINE
        val blob = if (inline) f.readBytes() else if (m.mime.startsWith("image/")) files.preview(f) else Packet.NONE
        val saved = m.copy(got = if (inline) m.size else 0)
        db.transaction {
            db.add(saved)
            queue(m.chat, obj("t" to "media", "id" to m.id, "kind" to m.kind, "name" to m.name, "size" to m.size, "mime" to m.mime, "dur" to m.dur,
                "lv" to m.levels, "inline" to inline, "at" to m.at), blob, m.id)
        }
        tell("t" to "update", "chat" to m.chat, "msg" to message(saved))
    }

    private fun queue(chat: String, j: JSONObject, blob: ByteArray = Packet.NONE, id: String = UUID.randomUUID().toString()) {
        db.queue(id, chat, Packet(j, blob).bytes())
        loop.post { pump() }
    }

    private fun seal(c: Contact, b: ByteArray) = Crypto.seal(key, Base64.decode(c.pub, Base64.NO_WRAP), b)

    /** Tries everything that is still waiting: directly when the friend is near, otherwise through the server. */
    private fun pump() {
        var n = 0
        for (o in db.outbox()) {
            val c = db.contact(o.chat) ?: continue
            if (!c.friend || o.id in sending) continue
            if (lan.sees(c.pub)) {
                sending += o.id
                sender(c.pub).execute {
                    val ok = lan.send(c.pub, seal(c, o.body))
                    loop.post { sending -= o.id; if (ok) delivered(o.id) else pump() }
                }
            } else if (online && c.uid != null && !o.stored) {
                if (++n > 30) break // stay under the server's speed limit; the rest follows in a moment
                cloud.message(c.uid, o.id, seal(c, o.body))
                db.stored(o.id)
            }
        }
        if (n > 30) loop.later(1000) { pump() }
    }

    private fun sender(pub: String) = senders.getOrPut(pub) { Executors.newSingleThreadExecutor() }

    private fun delivered(id: String) { if (db.done(id)) status(id, Msg.DELIVERED) }
    private fun status(id: String, st: Int) { if (db.status(id, st)) tell("t" to "status", "id" to id, "st" to st) }

    /** Now or never: typing, calls and file pieces are not worth keeping. */
    private fun live(chat: String, p: Packet) {
        val c = db.contact(chat) ?: return
        if (!c.friend) return
        if (lan.sees(c.pub)) sender(c.pub).execute { if (!lan.send(c.pub, seal(c, p.bytes()))) loop.post { cloudLive(c, p) } }
        else cloudLive(c, p)
    }

    private fun cloudLive(c: Contact, p: Packet) { if (c.uid != null && c.uid in present) cloud.live(c.uid, UUID.randomUUID().toString(), seal(c, p.bytes())) }

    private fun lanLive(pub: String, p: Packet, done: (Boolean) -> Unit) = sender(pub).execute {
        val ok = lan.send(pub, Crypto.seal(key, Base64.decode(pub, Base64.NO_WRAP), p.bytes()))
        loop.post { done(ok) }
    }

    // ---------- receiving ----------
    override fun cloudFrame(live: Boolean, from: String, id: String, at: Long, sealed: ByteArray) {
        val c = db.byUid(from)
        val o = Crypto.open(key, sealed)
        // Confirm even what cannot be opened (sent to an older key); otherwise it would come back forever.
        if (c != null && c.friend && o != null && Base64.encodeToString(o.senderPub, Base64.NO_WRAP) == c.pub) Packet.read(o.plaintext)?.let { safely(c, it, at) }
        if (live) return
        val batch = acks.getOrPut(from) { ArrayList() }
        batch += id
        if (batch.size == 1) loop.later(80) { flushAcks(from) } else if (batch.size >= 400) flushAcks(from)
    }

    private fun flushAcks(from: String) { acks.remove(from)?.let { cloud.command(obj("t" to "ack", "from" to from, "ids" to JSONArray(it))) } }

    /** A broken packet (another version, or a bad sender) is dropped. It must not crash the app or block the ones after it. */
    private fun safely(c: Contact, p: Packet, at: Long) {
        try { received(c, p, at) } catch (e: Exception) { Log.w("buzz", "dropped a broken ${p.type} packet", e) }
    }

    private fun lanFrame(sealed: ByteArray, ip: InetAddress, port: Int): Boolean {
        val o = Crypto.open(key, sealed) ?: return false
        val p = Packet.read(o.plaintext) ?: return false
        val from = Base64.encodeToString(o.senderPub, Base64.NO_WRAP)
        return loop.ask {
            val c = db.byPub(from)?.takeIf { it.friend }
            val who = c?.let { Profile(from, it.user, it.name, it.color) } ?: p.json.optJSONObject("me")?.let { Profile(from, it.optString("user").take(20), it.optString("name").take(30), Lan.color(it.optString("color"))) }
            if (who != null) lan.learn(who, ip, port)
            if (c != null) { safely(c, p, System.currentTimeMillis()); true } else stranger(who, p)
        }.get(12, TimeUnit.SECONDS)
    }

    /** Someone near who is not a friend may only ask to be one, or answer our own request. */
    private fun stranger(who: Profile?, p: Packet): Boolean {
        if (who == null || who.name.isBlank()) return false
        when (p.type) {
            "ask" -> {
                if (db.requests().any { it.pub == who.pub && !it.incoming }) { // both asked
                    befriend(db.byPub(who.pub)?.id, who.pub, null, who.user, who.name, who.color, true)
                    lanLive(who.pub, Packet(obj("t" to "yes", "me" to person(me!!)))) {}
                    return true
                }
                val r = Request(who.pub, null, who.user, who.name, who.color, incoming = true, lan = true)
                db.save(r)
                tell("t" to "request", "user" to request(r))
                if (!visible) alerts?.request(r.name)
            }
            "yes" -> {
                if (db.requests().none { it.pub == who.pub && !it.incoming }) return false
                befriend(db.byPub(who.pub)?.id, who.pub, null, who.user, who.name, who.color, true)
            }
            else -> return false
        }
        return true
    }

    private fun received(c: Contact, p: Packet, at: Long) {
        val j = p.json
        val id = j.optString("id")
        val time = minOf(j.optLong("at", at), System.currentTimeMillis())
        when (p.type) {
            "text" -> if (validId(id) && db.firstTime(id)) arrived(c, Msg(id, c.id, false, "text", j.getString("text"), quote = j.optJSONObject("q")?.toString(), at = time, status = Msg.READ, unread = true))
            "media" -> if (validId(id) && db.firstTime(id)) {
                val inline = j.getBoolean("inline")
                val size = if (inline) p.blob.size.toLong() else j.getLong("size").coerceAtLeast(1)
                val kind = j.getString("kind").takeIf { it in setOf("photo", "file", "voice") } ?: return
                if (inline) files.of(id).writeBytes(p.blob) else if (p.blob.isNotEmpty()) files.thumb(id).writeBytes(p.blob)
                arrived(c, Msg(id, c.id, false, kind, name = j.getString("name").take(200), size = size, mime = j.getString("mime").take(100), path = files.of(id).path,
                    got = if (inline) size else 0, dur = j.optInt("dur"), levels = j.str("lv"), at = time, status = Msg.READ, unread = true))
                if (!inline) want(id)
            }
            "react" -> db.msg(id)?.takeIf { it.chat == c.id }?.let { db.reaction(id, j.str("r")?.take(16)); tell("t" to "react", "chat" to c.id, "id" to id, "r" to j.str("r")?.take(16)) }
            "remove" -> if (validId(id)) {
                db.firstTime(id) // if the message itself is still on its way, it must not appear later
                db.msg(id)?.takeIf { it.chat == c.id && !it.mine }?.let { db.delete(id); files.delete(id); tell("t" to "remove", "chat" to c.id, "id" to id) }
            }
            "read" -> { val ids = j.getJSONArray("ids"); for (i in 0 until ids.length()) db.msg(ids.getString(i))?.takeIf { it.chat == c.id && it.mine }?.let { db.done(it.id); status(it.id, Msg.READ) } }
            "typing" -> tell("t" to "typing", "chat" to c.id, "on" to j.optBoolean("on"))
            "want" -> give(c, id, j.getLong("off"), j.getInt("n"))
            "piece" -> piece(c, id, j.getLong("off"), p.blob)
            "call" -> {
                val s = j.getJSONObject("s")
                if (s.optString("k") == "ring" && !visible) alerts?.ring(c, s.optBoolean("video"))
                if (s.optString("k") == "hang") alerts?.stopRinging()
                tell("t" to "signal", "chat" to c.id, "s" to s)
            }
        }
    }

    private fun arrived(c: Contact, m: Msg) {
        db.add(m)
        tell("t" to "msg", "chat" to c.id, "msg" to message(m))
        if (visible && openChat == c.id) read(c.id) else if (!visible || openChat != c.id) alerts?.message(c, db.unread(c.id))
    }

    /** Sends the newest message to the screen again, after a reply from a notification. */
    fun refresh(chat: String) { db.messages(chat, n = 1).lastOrNull()?.let { tell("t" to "msg", "chat" to chat, "msg" to message(it)) } }

    fun read(chat: String) {
        val ids = db.unread(chat).filter { it.kind != "note" }.map { it.id }
        alerts?.clear(chat)
        if (ids.isEmpty()) return
        db.markRead(chat)
        queue(chat, obj("t" to "read", "ids" to JSONArray(ids)))
        tell("t" to "unread", "chat" to chat, "n" to 0)
    }

    // ---------- large files: the receiver asks for pieces, so a transfer continues where it stopped ----------
    private fun want(id: String) {
        val m = db.msg(id) ?: return
        val c = db.contact(m.chat) ?: return
        pulls[id] = System.currentTimeMillis()
        live(c.id, Packet(obj("t" to "want", "id" to id, "off" to m.got, "n" to WINDOW)))
    }

    private fun pull() {
        val now = System.currentTimeMillis()
        for (m in db.unfinished()) {
            val c = db.contact(m.chat) ?: continue
            if (reachable(c) && now - (pulls[m.id] ?: 0) > 6000) want(m.id)
        }
    }

    private fun give(c: Contact, id: String, off: Long, n: Int) {
        val m = db.msg(id)?.takeIf { it.mine && it.chat == c.id && it.media } ?: return
        if (off !in 0..m.size) return
        if (off > m.got) { db.got(id, off); tell("t" to "progress", "chat" to c.id, "id" to id, "got" to off, "size" to m.size) }
        if (off == m.size) return
        RandomAccessFile(files.of(id), "r").use { f ->
            f.seek(off)
            var at = off
            repeat(n.coerceIn(1, WINDOW)) {
                if (at >= m.size) return
                val b = ByteArray(minOf(PIECE.toLong(), m.size - at).toInt()).also { f.readFully(it) }
                live(c.id, Packet(obj("t" to "piece", "id" to id, "off" to at), b))
                at += b.size
            }
        }
    }

    private fun piece(c: Contact, id: String, off: Long, b: ByteArray) {
        val m = db.msg(id)?.takeIf { !it.mine && it.chat == c.id && it.media } ?: return
        if (off != m.got || b.isEmpty() || off + b.size > m.size) return // a repeat, or a gap that the next request closes
        RandomAccessFile(files.of(id), "rw").use { it.seek(off); it.write(b) }
        val got = off + b.size
        db.got(id, got)
        pulls[id] = System.currentTimeMillis()
        tell("t" to "progress", "chat" to c.id, "id" to id, "got" to got, "size" to m.size)
        if (got == m.size || (got / PIECE) % WINDOW == 0L) want(id)
        if (got == m.size) { pulls.remove(id); db.msg(id)?.let { tell("t" to "update", "chat" to c.id, "msg" to message(it)) } }
    }

    // ---------- who is reachable ----------
    private fun reachable(c: Contact) = lan.sees(c.pub) || (online && c.uid in present)

    private fun peersChanged() {
        tell("t" to "peers", "list" to peersJson())
        contactsChanged()
        val now = lan.peers().map { it.profile.pub }.toSet()
        if ((now - nearIds).isNotEmpty()) { pump(); pull() }
        nearIds = now
    }

    private fun contactsChanged() {
        for (c in db.contacts()) if (c.friend) tell("t" to "presence", "chat" to c.id, "on" to reachable(c), "near" to lan.sees(c.pub))
    }

    // ---------- what the screen gets ----------
    private fun person(p: Profile) = obj("user" to p.user, "name" to p.name, "color" to p.color)
    private fun request(r: Request) = obj("pub" to r.pub, "user" to r.user, "name" to r.name, "color" to r.color)
    private fun peersJson() = JSONArray(lan.peers().map { p -> person(p.profile).put("pub", p.profile.pub).put("chat", db.byPub(p.profile.pub)?.takeIf { it.friend }?.id) })
    private fun contact(c: Contact, msgs: Boolean) = obj("id" to c.id, "user" to c.user, "name" to c.name, "color" to c.color, "on" to reachable(c), "near" to lan.sees(c.pub), "unread" to db.unread(c.id).count { it.kind != "note" },
        "safety" to Crypto.safetyNumber(key.pub, Base64.decode(c.pub, Base64.NO_WRAP)), "msgs" to if (msgs) JSONArray(db.messages(c.id).map { message(it) }) else null)

    private fun message(m: Msg) = obj("id" to m.id, "me" to m.mine, "k" to m.kind, "text" to m.text, "name" to m.name, "size" to m.size, "mime" to m.mime, "got" to m.got, "dur" to m.dur,
        "lv" to m.levels?.let { JSONArray(it) }, "q" to m.quote?.let { JSONObject(it) }, "at" to m.at, "st" to m.status, "r" to m.reaction, "thumb" to (m.media && !m.complete && files.thumb(m.id).exists()))

    companion object {
        const val INLINE = 180 * 1024
        const val PIECE = 128 * 1024
        const val WINDOW = 8
    }
}
