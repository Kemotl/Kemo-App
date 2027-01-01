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
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

/** Everything the app does. The screen only shows it, so chats keep working while the app is closed. */
class Engine(
    private val ctx: Context,
    space: String = "main",
    server: String = Config.SERVER,
    private val alerts: Alerts? = null,
    private val restart: () -> Unit = {}, // after signing in or out, the app needs an engine with the new key
    lanPort: Int = Lan.PORT,
    lanTargets: List<java.net.InetSocketAddress>? = null
) : Cloud.Events {

    /** What the system shows outside the app. */
    interface Alerts {
        fun message(c: Contact, unread: List<Msg>)
        /** A message arrived while the app is open on another screen. */
        fun tone()
        fun missed(c: Contact, video: Boolean)
        fun clear(chat: String)
        fun request(name: String)
        fun news(text: String)
        /** For the admin: a place for backups is nearly full. */
        fun storage(text: String)
        fun ring(c: Contact, video: Boolean, visible: Boolean)
        fun stopRinging()
        /** Something a home screen widget shows has changed. */
        fun changed()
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
    private val quick = ConcurrentHashMap<String, ExecutorService>() // call sound and picture: late ones are dropped, never queued
    private val picked = ConcurrentHashMap<String, Picked>()

    @Volatile private var me: Profile? = null
    private var online = false
    private val present = HashSet<String>()          // server ids that are online
    private val sending = HashSet<String>()          // message ids on their way over the local network
    private val acks = HashMap<String, MutableList<String>>()
    private val pulls = HashMap<String, Long>()      // incoming file -> last progress
    private val replies = HashMap<String, (JSONObject) -> Unit>() // server commands waiting for an answer
    private var nearIds = emptySet<String>()
    private val asking = HashMap<String, (JSONObject) -> Unit>() // questions Buzz AI has not answered yet
    private val shownPresence = HashMap<String, Pair<Boolean, Boolean>>() // what the screen already knows; it is told only about changes

    @Volatile var screen: ((JSONObject) -> Unit)? = null
    @Volatile var visible = false
        set(v) { field = v; lan.fast = v; loop.post { if (v) { cloud.nudge(); openChat?.let { read(it) } } else autoBackup(true) } }
    private var openChat: String? = null
    private var finding: String? = null
    private var groupsSent = false
    private val askedGroups = HashSet<String>()
    private val work = Executors.newSingleThreadExecutor() // slow things that must not hold up the chat
    private val http = OkHttpClient.Builder().callTimeout(15, TimeUnit.SECONDS).build()
    private val photoBase = server.replaceFirst("ws", "http").removeSuffix("/ws") + "/photo/"
    private val restoring get() = db.get("restoring") == "1"
    private var held: ArrayList<() -> Unit>? = null // what arrives while an old backup is still being put back
    private var parts: Array<ByteArray?>? = null
    private var dirty = true
    private var backedUp = 0L
    private var backupSize = 0
    private val tunnels = HashMap<String, Tunnel>() // one for each person in a call
    private val ringing = HashMap<String, Boolean>() // calls nobody can see yet, because no screen exists
    private var newPhoto: ByteArray? = null
    private var lastRing = ""
    private var quieted = "" // this call was answered or refused, so repeated ring signals stay silent

    fun start() = loop.post {
        db.get("me")?.let { val j = JSONObject(it); me = Profile(pub, j.getString("user"), j.getString("name"), j.getString("color"), j.str("photo")) }
        db.forgetOldSeen()
        noAccount = db.get("local") == "1" && db.get("online") != "1"
        if ((me != null || restoring) && db.get("replaced") == null) connect()
        loop.every(4000) { pump(); pull() }
        loop.every(60_000) { autoBackup(false) }
        sweep()
        loop.every(5_000) { sweep() }
    }

    fun stop() {
        tunnels.values.forEach { it.close() }
        work.shutdownNow()
        http.dispatcher.executorService.shutdown()
        lan.stop()
        loop.ask { cloud.stop() }.get(5, TimeUnit.SECONDS)
        senders.values.forEach { it.shutdownNow() }
        quick.values.forEach { it.shutdownNow() }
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

    @Volatile private var noAccount = false // chatting only with people nearby
    private fun myProfile() = me?.let { if (noAccount) Profile(it.pub, it.user, it.name, it.color, it.photo, true) else it }

    /** Two people without accounts have no way to look each other up, so being near is enough. Someone removed stays removed. */
    private fun joinNearby(p: Profile) {
        if (!noAccount || !p.local || p.name.isBlank() || db.byPub(p.pub)?.friend == true || db.get("gone:${p.pub}") != null) return
        befriend(db.byPub(p.pub)?.id, p.pub, null, p.user, p.name, p.color, true, p.photo)
        lanLive(p.pub, Packet(obj("t" to "ask", "me" to person(me!!).put("l", 1)))) {}
    }
    private fun tell(vararg p: Pair<String, Any?>) { screen?.invoke(obj(*p)) }

    // ---------- commands from the screen ----------
    fun command(m: JSONObject, answer: (JSONObject) -> Unit) = loop.post {
        fun ok(vararg p: Pair<String, Any?>) = answer(obj("ok" to true, *p))
        fun no(why: String) = answer(obj("ok" to false, "error" to why))
        val chat = m.str("chat")
        if (chat != null && m.optString("c") in setOf("send", "media", "sticker", "forward", "game_new") && !mayPost(chat)) return@post no("Only admins can send here")
        when (m.optString("c")) {
            "admin" -> {
                val what = m.getString("do")
                val admin = db.get("admin") == "1"
                if (what == "am") return@post ok("yes" to admin)
                if (!admin || what !in setOf("list", "news", "move", "storage")) return@post no("not_admin")
                if (what == "storage") {
                    val q = obj("t" to "admin_storage", "do" to m.getString("what"))
                    for (k in listOf("from", "to", "layer", "on", "after", "username", "rules")) if (m.has(k)) q.put(k, m.get(k))
                    return@post server(q, if (m.getString("what") == "list") "admin_backups" else "admin_storage", 90_000, answer) // a round of moving takes a while
                }
                server(obj("t" to "admin_$what", "text" to m.str("text"), "lost" to m.str("lost"), "fresh" to m.str("fresh")), if (what == "list") "admin_list" else "admin_done", answer = answer)
            }
            "boot" -> { shownPresence.clear(); ok("me" to me?.let { person(it) }, "restoring" to restoring, "replaced" to (db.get("replaced") != null), "email" to db.get("email"), "cloud" to online, "hasOnline" to (db.get("online") == "1"), "local" to (db.get("local") == "1"), "google" to (db.get("google") == "1"), "contacts" to JSONArray(db.contacts().filter { it.friend }.map { contact(it, true) } + db.groups().map { groupJson(it, true) }),
                "requests" to JSONArray(db.requests().filter { it.incoming }.map { request(it) }), "sent" to JSONArray(db.requests().filter { !it.incoming }.map { it.user }), "peers" to peersJson(), "calls" to JSONArray(db.get("calls") ?: "[]")) }
            "check" -> if (startCloud()) server(obj("t" to "check", "username" to m.getString("username")), "check", answer = answer) else no("connecting")
            "signup" -> signup(m, answer)
            // no account and no internet: a name on this phone, for chatting with people nearby
            "local" -> {
                val name = m.optString("name").trim().take(30)
                if (me != null || name.isEmpty()) no("bad_name")
                else {
                    val user = name.lowercase().filter { it in 'a'..'z' || it in '0'..'9' }.take(12).ifEmpty { "buzz" } + (1000..9999).random()
                    saveMe(obj("username" to user, "name" to name, "color" to Lan.color(m.optString("color"))))
                    db.set("local", "1")
                    noAccount = db.get("online") != "1"
                    connect()
                    ok("me" to person(me!!))
                }
            }
            // nothing else has connected yet on a fresh phone; the screen tries again while it says "connecting"
            "login" -> if (!startCloud()) no("connecting") else passwordKeys(m) { k ->
                server(obj("t" to "login", "email" to m.getString("email"), "auth" to k.auth, "code" to m.str("code")), "vault") { r ->
                    if (!r.optBoolean("ok")) return@server answer(r)
                    val priv = Box.open(k.seal, Base64.decode(r.getString("vault"), Base64.NO_WRAP)) ?: return@server no("bad_login")
                    ok()
                    become(priv, m.getString("email").trim().lowercase())
                }
            }
            "mail_code" -> if (!startCloud()) no("connecting") else server(obj("t" to "mail_code", "email" to m.getString("email")), "code_sent", answer = answer)
            "google_in" -> google(m.getString("token"), answer)
            "server" -> ok("mail" to cloud.mail, "google" to cloud.google, "linked" to (db.get("google") == "1"))
            "ai" -> ask(m, answer)
            "ai_log" -> { if (m.has("log")) db.set("ai", m.getJSONArray("log").toString().takeIf { it.length < 400_000 }); ok("log" to JSONArray(db.get("ai") ?: "[]")) }
            "ai_drop" -> { for (id in strings(m.getJSONArray("ids"))) if (id.startsWith("ai_") && validId(id)) files.delete(id); ok() }
            // a picture from Buzz AI becomes an ordinary picked file, to send, use as a story or save
            "ai_use" -> {
                val src = m.getString("id").takeIf { it.startsWith("ai_") && validId(it) }?.let { files.of(it) }
                if (src?.exists() != true) no("That picture is no longer on this phone")
                else { val p = Picked(UUID.randomUUID().toString(), files.of(UUID.randomUUID().toString()), "Buzz AI ${System.currentTimeMillis()}.jpg", "image/jpeg"); src.copyTo(p.file); offer(p); ok("token" to p.token, "name" to p.name, "size" to p.file.length(), "mime" to p.mime) }
            }
            "set_login" -> passwordKeys(m) { k ->
                server(obj("t" to "set_login", "email" to m.getString("email"), "auth" to k.auth, "vault" to vault(k), "code" to m.str("code")), "login_set") { r ->
                    if (r.optBoolean("ok")) { db.set("email", r.getString("email")); dirty = true; autoBackup(true) }
                    answer(r)
                }
            }
            "qr_show" -> backup { saved ->
                if (!saved) return@backup no("offline")
                val id = Crypto.hex(Box.random(16))
                val secret = Box.random(32)
                val box = Box.close(secret, obj("k" to Base64.encodeToString(key.priv, Base64.NO_WRAP), "e" to db.get("email")).toString().toByteArray())
                server(obj("t" to "handoff_put", "id" to id, "blob" to Base64.encodeToString(box, Base64.NO_WRAP)), "handoff_ready") { r ->
                    answer(if (r.optBoolean("ok")) r.put("qr", QR + id + ":" + Crypto.hex(secret)) else r)
                }
            }
            // The recovery code is the account's key itself, so it works even when the password is forgotten.
            "recovery_show" -> if (db.get("email") == null) no("Add an email and password first") else backup { saved ->
                if (!saved) no("Connect to the internet first, so your chats are saved") else ok("code" to Recovery.code(key.priv))
            }
            "recovery_use" -> {
                val priv = Recovery.key(m.getString("code"))
                if (me != null) no("Log out first")
                else if (priv == null) no("That code is not complete or has a typing mistake")
                else { ok(); become(priv, null) }
            }
            "qr_use" -> {
                val q = m.getString("qr").removePrefix(QR).split(":")
                if (!m.getString("qr").startsWith(QR) || q.size != 2 || !Regex("[0-9a-f]{64}").matches(q[1])) return@post no("That is not a Buzz login code")
                if (!startCloud()) return@post no("connecting")
                server(obj("t" to "handoff_get", "id" to q[0]), "handoff") { r ->
                    if (!r.optBoolean("ok")) return@server no(if (r.optString("error") == "not_found") "This code has expired. Show a new one." else r.optString("error"))
                    val j = Box.open(Crypto.unhex(q[1]), Base64.decode(r.getString("blob"), Base64.NO_WRAP))?.let { JSONObject(String(it)) } ?: return@server no("This code is damaged. Show a new one.")
                    ok()
                    become(Base64.decode(j.getString("k"), Base64.NO_WRAP), j.str("e"))
                }
            }
            // without an account there is nothing to save: leaving just clears this phone
            "logout" -> if (db.get("online") != "1" || (m.optBoolean("lose_chats") && db.get("google") == "1")) { ok(); leave() } else if (db.get("email") == null) no("Add an email and password first, or you could not get back in.") else backup { saved ->
                if (!saved) return@backup no("Connect to the internet first, so your chats are saved before you log out.")
                ok()
                leave()
            }
            "leave" -> { ok(); leave() } // from the "used on another phone" screen
            "use_here" -> { db.set("replaced", null); ok(); restart() }
            "set_profile" -> { server(obj("t" to "set_profile", "name" to m.getString("name"), "color" to m.getString("color")), "my_profile", answer = answer) }
            "set_photo" -> {
                val own = m.str("token")?.let { picked.remove(it) ?: return@post no("bad_photo") }
                if (own == null) setPhoto(Base64.decode(m.getString("data"), Base64.DEFAULT), answer)
                else work.execute {
                    val jpg = files.avatar(own.file)
                    own.file.delete()
                    loop.post { if (jpg == null) no("bad_photo") else setPhoto(jpg, answer) }
                }
            }
            "sticker" -> { sticker(chat!!, m.getString("id"), m.getString("s")); ok() }
            "sticker_own" -> { ownSticker(chat!!, m.getString("id"), Base64.decode(m.getString("img"), Base64.DEFAULT), m.str("snd")?.let { Base64.decode(it, Base64.DEFAULT) } ?: Packet.NONE); ok() }
            "call_log" -> { logCall(db.contact(chat!!)!!, m.getBoolean("video"), m.getBoolean("out"), m.getInt("secs"), m.getBoolean("missed")); ok() }
            "tunnel" -> {
                val host = ownAddress()
                if (host == null) return@post no("offline")
                tunnels.remove(chat!!)?.close()
                // in a group call each phone sends to several others, so packets are batched longer to stay under the server's speed limit
                val t = Tunnel(host, if (m.optBoolean("group")) 60 else 20) { b -> loop.post { if (cloud.waiting < 40_000) live(chat, Packet(obj("t" to "udp"), b)) } }
                tunnels[chat] = t
                ok("host" to host.hostAddress!!.substringBefore('%'), "port" to t.port)
            }
            "tunnel_close" -> {
                if (chat != null) tunnels.remove(chat)?.close() else { tunnels.values.forEach { it.close() }; tunnels.clear() }
                ok()
            }
            "find" -> { finding = m.getString("username"); server(obj("t" to "find", "username" to m.getString("username")), "found", answer = answer) }
            "request" -> askFriend(m, answer)
            "accept" -> accept(m.getString("pub"), answer)
            "decline" -> {
                db.requests().firstOrNull { it.pub == m.getString("pub") }?.let { r -> if (!r.lan && r.uid != null) cloud.command(obj("t" to "decline", "id" to r.uid)) }
                db.dropRequest(m.getString("pub")); ok()
            }
            "group_create" -> createGroup(m.getString("name"), strings(m.getJSONArray("chats")), answer)
            "group_add", "group_remove", "group_admin", "group_edit" -> changeGroup(m, answer)
            "group_leave" -> { db.group(chat!!)?.let { leaveGroup(it) }; ok() }
            "unfriend", "block" -> {
                val c = db.contact(chat!!)
                if (c != null) {
                    c.uid?.let { cloud.command(obj("t" to if (m.getString("c") == "block") "block" else "remove", "id" to it)) }
                    unfriend(c)
                }
                ok()
            }
            "send" -> { send(chat!!, m.getString("id"), m.getString("text"), m.optJSONObject("q"), m.optJSONObject("play")); ok() }
            "score" -> answer(scored(m.getString("g"), m.optInt("top"), m.optBoolean("win")))
            "scores" -> ok("list" to scores())
            "media" -> {
                val p = picked.remove(m.getString("token")) ?: return@post no("The file is no longer available")
                if (m.optBoolean("once") && p.mime.startsWith("image/")) once(chat!!, m.getString("id"), p, answer) else { media(chat!!, m.getString("id"), p); ok() }
            }
            "once_done" -> {
                val old = db.msg(m.getString("id"))
                if (old != null && !old.mine && db.get("once:${old.id}") != null) { db.set("once:${old.id}", "seen"); files.delete(old.id); tell("t" to "update", "chat" to old.chat, "msg" to message(old)) }
                ok()
            }
            "set_ttl" -> {
                val s = m.getInt("secs")
                if (s !in TTLS) no("bad_time") else { setTtl(chat!!, s); queue(chat, obj("t" to "ttl", "s" to s)); ok() }
            }
            "stories" -> ok("list" to stories())
            "story_add" -> {
                fun part(k: String) = m.str(k)?.let { Base64.decode(it, Base64.DEFAULT) } ?: Packet.NONE
                if (addStory(part("img"), m.optString("text"), m.optString("color"), part("snd"), m.optString("song"), m.optString("title"), m.optString("bg"), songLook(m))) ok() else no("That story is empty or too large")
            }
            "story_seen" -> { story(m.getString("id"))?.let { db.set("story:${m.getString("id")}", it.put("seen", true).toString()) }; ok() }
            "story_like" -> { likeStory(m.getString("id"), m.getBoolean("on")); ok() }
            "story_remove" -> { removeStory(m.getString("id")); ok() }
            "game_new" -> {
                val id = m.getString("id")
                val kind = m.str("kind") ?: "xo"
                val start = Game.start(kind, mine = true)
                if (!validId(id) || start == null || db.contact(chat!!)?.friend != true) no("You are not friends")
                else {
                    db.transaction { db.add(Msg(id, chat, true, "game", start)); queue(chat, obj("t" to "game", "id" to id, "k" to kind, "at" to System.currentTimeMillis()), id = id) }
                    tell("t" to "msg", "chat" to chat, "msg" to message(db.msg(id)!!)); ok()
                }
            }
            "game_move" -> {
                val old = db.msg(m.getString("id"))
                val i = m.getInt("i")
                val next = old?.takeIf { it.kind == "game" }?.let { Game.move(it.text, true, i) }
                if (old == null || next == null) no("That move is not allowed")
                else {
                    db.transaction { db.setText(old.id, next); queue(old.chat, obj("t" to "move", "id" to old.id, "i" to i)) }
                    tell("t" to "update", "chat" to old.chat, "msg" to message(db.msg(old.id)!!)); ok()
                }
            }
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
                    val admin = db.group(old.chat)?.admins?.contains(pub) == true
                    db.delete(old.id); db.cancel(old.id); db.firstTime(old.id); files.delete(old.id)
                    if (old.mine || admin) queue(old.chat, obj("t" to "remove", "id" to old.id))
                }
                ok()
            }
            "edit" -> {
                val old = db.msg(m.getString("id"))
                val text = m.getString("text").trim().take(20_000)
                if (old == null || !old.mine || old.kind != "text" || text.isEmpty()) no("That message cannot be edited")
                else {
                    db.transaction { db.edit(old.id, text); queue(old.chat, obj("t" to "edit", "id" to old.id, "text" to text)) }
                    ok("msg" to message(db.msg(old.id)!!))
                }
            }
            "forward" -> forward(m.getString("id"), chat!!)?.let { no(it) } ?: ok()
            "search" -> ok("msgs" to JSONArray(db.search(chat!!, m.getString("q").trim()).map { message(it) }))
            "find_all" -> ok("list" to JSONArray(m.getString("q").trim().take(80).takeIf { it.length > 1 }?.let { db.searchAll(it) }.orEmpty().map { x -> obj("chat" to x.chat, "id" to x.id, "text" to x.text.take(160), "at" to x.at, "me" to x.mine, "who" to (nameOf(x.sender) ?: db.contact(x.chat)?.name)) }))
            "shared" -> ok("msgs" to JSONArray(db.shared(chat!!).map { message(it) }))
            "open" -> { openChat = chat; if (chat != null) read(chat); ok() }
            "mute" -> { db.set("mute:${chat!!}", if (m.getBoolean("on")) "1" else null); ok() }
            "older" -> ok("msgs" to JSONArray(db.messages(chat!!, m.getLong("before")).map { message(it) }))
            "typing" -> { typing(chat!!, m.getBoolean("on"), m.optBoolean("rec")); ok() }
            "signal" -> { if (db.group(chat!!) != null && m.getJSONObject("s").optString("k") == "hang") quieted = lastRing; live(chat!!, Packet(obj("t" to "call", "s" to m.getJSONObject("s")))); ok() }
            "quiet" -> { quieted = lastRing; alerts?.stopRinging(); ok() }
            "calls" -> { db.set("calls", m.getJSONArray("list").toString()); ok() }
            "delete_account" -> {
                val u = me?.user
                if (!m.getString("username").equals(u, ignoreCase = true)) no("That is not your username")
                else server(obj("t" to "delete_account", "username" to u), "deleted") { r -> answer(r); if (r.optBoolean("ok")) leave() }
            }
            else -> no("unknown command")
        }
    }

    fun offer(p: Picked) { picked[p.token] = p }

    private fun startCloud(): Boolean { if (!cloud.proven) cloud.start(); return cloud.proven }

    // ---------- signing in and out ----------
    /** Stretching a password takes a moment on purpose, so it runs beside the chat. */
    private fun passwordKeys(m: JSONObject, then: (PasswordKeys) -> Unit) {
        val email = m.getString("email")
        val password = m.getString("password")
        work.execute { val k = PasswordKeys(email, password); loop.post { then(k) } }
    }

    private fun vault(k: PasswordKeys) = Base64.encodeToString(Box.close(k.seal, key.priv), Base64.NO_WRAP)

    /** This phone takes over an existing account. Friends notice nothing, because the key stays the same. */
    private fun become(priv: ByteArray, email: String?) {
        db.wipe()
        files.wipe()
        db.set("online", "1")
        db.set("restoring", "1")
        db.set("email", email)
        secrets.become(priv)
        restart()
    }

    private fun leave() {
        me = null
        db.wipe()
        files.wipe()
        secrets.become(Crypto.generateKeyPair().priv)
        restart()
    }

    override fun cloudReplaced() {
        db.set("replaced", "1")
        tell("t" to "replaced")
    }

    private var saving: ((Boolean) -> Unit)? = null

    private fun backup(done: (Boolean) -> Unit) {
        if (!online || restoring) return done(false)
        val all = Backup(db, files, Box.derive(key.priv, "backup")).make()
        val n = (all.size + PART - 1) / PART
        dirty = false
        backupSize = all.size
        for (i in 0 until n) if (!cloud.part(i, n, all.copyOfRange(i * PART, minOf(all.size, (i + 1) * PART)))) return done(false)
        saving = done
        loop.later(40_000) { if (saving === done) { saving = null; dirty = true; done(false) } }
    }

    /** Small backups go often. Large ones wait, so they do not eat mobile data. */
    private fun autoBackup(leaving: Boolean) {
        if (!dirty || !online || restoring || saving != null || db.get("email") == null) return
        val pause = if (backupSize > 400_000) 3 * 3600_000L else if (leaving) 60_000L else 600_000L
        if (System.currentTimeMillis() - backedUp < pause) return
        backup {}
    }

    override fun cloudPart(i: Int, n: Int, part: ByteArray) {
        if (!restoring) return
        val p = parts?.takeIf { it.size == n } ?: arrayOfNulls<ByteArray>(n).also { parts = it }
        p[i] = part
        tell("t" to "restore_progress", "p" to p.count { it != null } * 100 / n)
        if (p.all { it != null }) { parts = null; restored(p.fold(java.io.ByteArrayOutputStream()) { o, b -> o.apply { write(b!!) } }.toByteArray()) }
    }

    private fun restored(box: ByteArray?) {
        if (box != null) try { Backup(db, files, Box.derive(key.priv, "backup")).restore(box) } catch (e: Exception) {
            Log.e("buzz", "the backup could not be read", e)
            tell("t" to "toast", "text" to "Your old chats could not be read. New messages will work.")
        }
        db.set("restoring", null)
        val waiting = held.orEmpty().toList()
        held = null
        waiting.forEach { it() }
        tell("t" to "signed_in")
        pull()
    }

    // ---------- profile photos ----------
    /** Blocking. The page asks for a photo by its id; it is downloaded once and kept. */
    fun photo(id: String): java.io.File? {
        if (!PHOTO_ID.matches(id)) return null
        val f = files.of("p_$id")
        if (f.exists()) return f
        return try {
            http.newCall(okhttp3.Request.Builder().url(photoBase + id).build()).execute().use { r ->
                if (!r.isSuccessful) return null
                val b = r.body!!.bytes()
                if (b.size > 80_000) return null
                f.apply { writeBytes(b) }
            }
        } catch (e: java.io.IOException) { null } // offline: the letter is shown until next time
    }

    // ---------- calls ----------
    private fun ownAddress(): InetAddress? {
        val cm = ctx.getSystemService(android.net.ConnectivityManager::class.java)
        val active = cm.getLinkProperties(cm.activeNetwork)?.linkAddresses?.map { it.address }.orEmpty()
        val any = java.net.NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }.flatMap { it.inetAddresses.toList() }
        val good = (active + any).filter { !it.isLoopbackAddress && !it.isLinkLocalAddress }
        return good.firstOrNull { it is java.net.Inet4Address } ?: good.firstOrNull()
    }

    private fun logCall(c: Contact, video: Boolean, out: Boolean, secs: Int, missed: Boolean) {
        val m = Msg(UUID.randomUUID().toString(), c.id, out, "call", obj("video" to video, "secs" to secs, "missed" to missed).toString(), status = Msg.READ, unread = missed && !(visible && openChat == c.id))
        db.add(m)
        dirty = true
        tell("t" to "msg", "chat" to c.id, "msg" to message(m))
        if (missed && !visible) alerts?.missed(c, video)
    }

    private fun unseenCallEnded(c: Contact) { ringing.remove(c.id)?.let { video -> if (screen == null) logCall(c, video, out = false, secs = 0, missed = true) } }

    // ---------- stickers ----------
    private fun sticker(chat: String, id: String, s: String) {
        require(validId(id) && validId(s))
        db.transaction {
            db.add(Msg(id, chat, true, "sticker", s))
            queue(chat, obj("t" to "sticker", "id" to id, "s" to s, "at" to System.currentTimeMillis()), id = id)
        }
        tell("t" to "update", "chat" to chat, "msg" to message(db.msg(id)!!))
    }

    private fun ownSticker(chat: String, id: String, img: ByteArray, snd: ByteArray) {
        require(validId(id) && img.size + snd.size <= INLINE)
        files.of(id).writeBytes(img)
        if (snd.isNotEmpty()) files.thumb(id).writeBytes(snd)
        db.transaction {
            db.add(Msg(id, chat, true, "sticker", name = if (snd.isNotEmpty()) "sound" else "", size = img.size.toLong(), got = img.size.toLong(), mime = "image/webp", path = files.of(id).path))
            queue(chat, obj("t" to "sticker", "id" to id, "img" to img.size, "at" to System.currentTimeMillis()), img + snd, id)
        }
        tell("t" to "update", "chat" to chat, "msg" to message(db.msg(id)!!))
    }

    /** Sends a copy of a message to another friend. Returns why not, or null when it is on its way. */
    private fun forward(from: String, chat: String): String? {
        val old = db.msg(from) ?: return "That message is gone"
        if (db.get("once:${old.id}") != null || old.kind == "game") return "This cannot be forwarded"
        if (db.contact(chat)?.friend != true && db.group(chat) == null) return "You are not friends"
        val id = UUID.randomUUID().toString()
        when {
            old.kind == "text" -> {
                send(chat, id, old.text, null)
                tell("t" to "msg", "chat" to chat, "msg" to message(db.msg(id)!!))
            }
            old.kind == "sticker" && old.text.isNotEmpty() -> sticker(chat, id, old.text)
            old.local -> return "This cannot be forwarded"
            else -> {
                val src = files.of(old.id)
                if (!src.exists() || !(old.mine || old.complete)) return "The file is not on this phone yet"
                if (old.kind == "sticker") ownSticker(chat, id, src.readBytes(), files.thumb(old.id).takeIf { it.exists() }?.readBytes() ?: Packet.NONE)
                else {
                    val copy = src.copyTo(files.of(id))
                    file(Msg(id, chat, true, old.kind, name = old.name, size = copy.length(), mime = old.mime, path = copy.path, dur = old.dur, levels = old.levels))
                }
            }
        }
        return null
    }

    private fun signup(m: JSONObject, answer: (JSONObject) -> Unit) {
        if (!startCloud()) return answer(obj("ok" to false, "error" to "connecting"))
        fun register(proof: JSONObject) {
            server(obj("t" to "register", "username" to m.getString("username"), "name" to m.getString("name"), "color" to Lan.color(m.getString("color")), "proof" to proof), "welcome") { r ->
                if (!r.optBoolean("ok")) return@server answer(r)
                db.set("online", "1")
                db.set("email", r.str("login"))
                db.set("google", if (r.optBoolean("google")) "1" else null)
                saveMe(r.getJSONObject("me"))
                connect()
                m.str("photo")?.let { b -> newPhoto = Base64.decode(b, Base64.DEFAULT).also { cloud.photo(it) } }
                answer(obj("ok" to true, "me" to person(me!!)))
            }
        }
        val token = m.str("google")
        if (token != null) register(obj("kind" to "google", "token" to token))
        else passwordKeys(m) { k -> register(obj("kind" to "email", "email" to m.getString("email"), "auth" to k.auth, "vault" to vault(k), "code" to m.str("code"))) }
    }

    /** With an account open, Google is added to it. Without one, Google opens the account it belongs to; "not_found" means there is none yet. */
    private fun google(token: String, answer: (JSONObject) -> Unit) {
        if (!startCloud()) return answer(obj("ok" to false, "error" to "connecting"))
        if (me != null) return server(obj("t" to "set_google", "token" to token), "google_set") { r -> if (r.optBoolean("ok")) db.set("google", "1"); answer(r) }
        server(obj("t" to "recover", "proof" to obj("kind" to "google", "token" to token)), "welcome") { r ->
            if (!r.optBoolean("ok")) return@server answer(r)
            db.set("online", "1")
            db.set("google", "1")
            saveMe(r.getJSONObject("me"))
            connect()
            answer(obj("ok" to true, "me" to person(me!!)))
        }
    }

    // ---------- Buzz AI ----------
    private fun ask(m: JSONObject, answer: (JSONObject) -> Unit) {
        val id = m.getString("id")
        require(validId(id))
        val q = obj("turns" to m.getJSONArray("turns"), "image" to m.str("image"), "voice" to m.str("voice"), "mode" to m.str("mode"), "style" to m.str("style")).toString().toByteArray()
        if (q.size > 250 * 1024) return answer(obj("ok" to false, "error" to if (m.has("voice")) "That was too long. Say it in less than 45 seconds." else "That picture is too large"))
        asking[id] = answer
        if (!cloud.ask(id, q)) { asking.remove(id); return answer(obj("ok" to false, "error" to "offline")) }
        loop.later(75_000) { asking.remove(id)?.invoke(obj("ok" to false, "error" to "ai_failed")) }
    }

    override fun cloudAi(id: String, head: JSONObject, body: ByteArray) {
        val answer = asking.remove(id) ?: return
        head.str("error")?.let { return answer(obj("ok" to false, "error" to it)) }
        val words = head.getInt("words")
        val said = JSONObject(String(body, 0, words))
        val picture = body.size > words
        if (picture) files.of("ai_$id").writeBytes(body.copyOfRange(words, body.size))
        answer(obj("ok" to true, "text" to said.optString("text"), "sources" to said.optJSONArray("sources"), "prompt" to said.str("prompt"), "heard" to said.str("heard"), "image" to if (picture) "ai_$id" else null, "left" to head.optJSONObject("left")))
    }

    /** Answers only after the server has really saved it. */
    private fun setPhoto(jpg: ByteArray, answer: (JSONObject) -> Unit) {
        newPhoto = jpg
        val done = { r: JSONObject -> replies.remove("my_profile"); answer(r) }
        replies["my_profile"] = done
        if (!cloud.photo(jpg)) return done(obj("ok" to false, "error" to "offline"))
        loop.later(20_000) { if (replies["my_profile"] === done) done(obj("ok" to false, "error" to "offline")) }
    }

    private fun saveMe(a: JSONObject) {
        db.set("admin", if (a.optBoolean("verified")) "1" else null)
        val p = Profile(pub, a.getString("username"), a.getString("name"), a.getString("color"), a.str("photo"))
        me = p
        db.set("me", person(p).toString())
    }

    // ---------- server ----------
    private fun server(m: JSONObject, expect: String, patience: Long = 8000, answer: (JSONObject) -> Unit) {
        if (!cloud.proven) return answer(obj("ok" to false, "error" to "offline"))
        val done = { r: JSONObject -> replies.remove(expect); answer(r) }
        replies[expect] = done
        cloud.command(m)
        loop.later(patience) { if (replies[expect] === done) done(obj("ok" to false, "error" to "offline")) }
    }

    override fun cloudState(online: Boolean) {
        this.online = online
        if (!online) { present.clear(); asking.values.toList().also { asking.clear() }.forEach { it(obj("ok" to false, "error" to "offline")) } }
        tell("t" to "cloud", "on" to online)
        contactsChanged()
        if (online && !restoring) { db.resendAll(); pump(); pull() }
    }

    override fun cloudNew() {
        // This phone has a profile, but the server does not know its key: the account was deleted there.
        if (me != null && db.get("online") == "1") tell("t" to "account_gone")
        if (restoring) { // a recovery code of an account that no longer exists
            tell("t" to "toast", "text" to "No account matches that code.")
            loop.later(2500) { leave() }
        }
        tell("t" to "proven")
    }

    override fun cloudEvent(m: JSONObject) {
        when (val t = m.getString("t")) {
            "welcome" -> {
                if (restoring) { // the old chats go back first, then everything that arrived since
                    saveMe(m.getJSONObject("me"))
                    held = arrayListOf({ welcome(m) })
                    parts = null
                    cloud.command(obj("t" to "restore"))
                } else { if (me != null) saveMe(m.getJSONObject("me")); welcome(m) }
                m.str("login")?.let { db.set("email", it) }
                db.set("google", if (m.optBoolean("google")) "1" else null)
                reply("welcome", m)
            }
            "found" -> {
                m.optJSONObject("user")?.let { foundPhoto(it); link(it) }
                if (m.optString("username").equals(finding, ignoreCase = true)) reply(t, m)
            }
            "check", "requested", "deleted", "vault", "login_set", "handoff", "handoff_ready", "code_sent", "google_set", "admin_list", "admin_done", "admin_storage", "admin_backups" -> reply(t, m)
            "news" -> news(m)
            "admin_warning" -> if (db.get("admin") == "1") {
                val place = m.getString("name").take(40)
                val text = "$place is ${m.getInt("percent")}% full. " + if (m.getInt("layer") == 1) "Soon new backups will not fit. The ones already saved are safe." else "No more backups move there until there is room. Nothing was lost."
                tell("t" to "admin_warning", "text" to text)
                alerts?.storage(text)
            }
            "my_profile" -> {
                val u = m.getJSONObject("user")
                newPhoto?.let { b -> u.str("photo")?.takeIf { PHOTO_ID.matches(it) }?.let { files.of("p_$it").writeBytes(b) } }
                newPhoto = null
                saveMe(u)
                reply(t, m)
                tell("t" to "me", "me" to person(me!!))
            }
            "profile" -> m.getJSONObject("user").let { u ->
                db.byUid(u.getString("id"))?.let { c ->
                    val n = c.copy(user = u.getString("username"), name = u.getString("name"), color = Lan.color(u.getString("color")), photo = u.str("photo")?.takeIf { PHOTO_ID.matches(it) })
                    db.save(n)
                    tell("t" to "contact", "contact" to contact(n, false))
                    if (n.photo != c.photo) db.groups().filter { it.has(n.pub) }.forEach { show(it) }
                }
            }
            "backup_saved" -> { backedUp = System.currentTimeMillis(); saving?.let { saving = null; it(true) } }
            "error" -> if (restoring && m.getString("code") == "no_backup") restored(null) else replies.keys.firstOrNull()?.let { k -> replies[k]?.invoke(obj("ok" to false, "error" to m.getString("code"))) }
            "stored" -> { db.stored(m.getString("id")); status(base(m.getString("id")), Msg.SENT) }
            "delivered" -> delivered(m.getString("id"))
            "send_error" -> if (m.getString("code") != "mailbox_full") {
                val id = m.getString("id")
                val member = db.waitingFor(id)?.let { db.contact(it) }
                // two members whose friendship is not there yet: ask for it and keep the message, it goes out at the next connection
                if (base(id) != id && m.getString("code") == "not_friends" && member != null && db.groups().any { it.has(member.pub) }) { cloud.command(obj("t" to "request", "username" to member.user)); return }
                db.done(id)
                if (base(id) == id) { db.failed(id); tell("t" to "status", "id" to id, "st" to Msg.FAILED) } // one member of a group does not fail it for all
            }
            "presence" -> { val id = m.getString("id"); if (m.getBoolean("on")) present += id else present -= id; contactsChanged(); if (m.getBoolean("on")) pull() }
            "request" -> {
                val u = m.getJSONObject("user")
                val r = Request(u.getString("pub"), u.getString("id"), u.getString("username"), u.getString("name"), u.getString("color"), incoming = true, lan = false)
                db.save(r)
                if (isFriend(r.pub) || inMyGroups(r.pub)) cloud.command(obj("t" to "accept", "id" to r.uid))
                else {
                    tell("t" to "request", "user" to request(r))
                    if (!visible) alerts?.request(r.name)
                }
            }
            "friend" -> { friend(m.getJSONObject("user"), true); pump() }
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
            if (isFriend(r.pub) || inMyGroups(r.pub)) cloud.command(obj("t" to "accept", "id" to r.uid))
            else tell("t" to "request", "user" to request(r), "quiet" to true)
        }
        db.groups().forEach { befriendMembers(it); askHistory(it) }
        // An invitation is lost if it reached an old version or arrived before the friendship did, so admins send it again.
        if (!groupsSent) { groupsSent = true; db.groups().filter { pub in it.admins }.forEach { push(it) } }
        val faceless = db.contacts().filter { it.friend && (it.uid == null || it.photo == null) }.sortedBy { it.uid != null }.map { it.user } + db.groups().flatMap { it.members }.filter { it.pub != pub && faceOf(it.pub) == null }.map { it.user }
        faceless.distinct().take(40).forEachIndexed { i, user -> loop.later(2000L + i * 700) { cloud.command(obj("t" to "find", "username" to user)) } }
    }

    private fun isFriend(p: String) = db.byPub(p)?.friend == true

    /** A friend added nearby is unknown to the server, so nothing reaches them from another network until it is told. */
    private fun link(u: JSONObject) {
        val c = db.byPub(u.getString("pub"))?.takeIf { it.friend && it.uid == null } ?: return
        cloud.command(obj("t" to "request", "username" to c.user))
    }

    /** A photo is public. It is only taken when the account found has this friend's own key. */
    private fun foundPhoto(u: JSONObject) {
        val p = u.getString("pub")
        val id = u.str("photo")?.takeIf { PHOTO_ID.matches(it) && it != faceOf(p) } ?: return
        val c = db.byPub(p)
        if (c != null) c.copy(photo = id).let { db.save(it); if (it.friend) tell("t" to "contact", "contact" to contact(it, false)) }
        else if (inMyGroups(p)) db.set("face:$p", id) else return
        db.groups().filter { it.has(p) }.forEach { show(it) }
    }
    private fun faceOf(p: String) = db.byPub(p)?.photo ?: db.get("face:$p")

    private fun friend(u: JSONObject, isNew: Boolean) {
        val uid = u.getString("id")
        val p = u.getString("pub")
        if (u.optBoolean("on")) present += uid
        val known = db.byUid(uid) ?: db.byPub(p)
        if (known != null && known.pub != p) keyChanged(known, p)
        befriend(known?.id, p, uid, u.getString("username"), u.getString("name"), u.getString("color"), isNew, u.str("photo")?.takeIf { PHOTO_ID.matches(it) })
    }

    private fun befriend(id: String?, p: String, uid: String?, user: String, name: String, color: String, isNew: Boolean, photo: String? = null) {
        val before = id?.let { db.contact(it) }
        val viaGroup = before?.friend != true && inMyGroups(p) && db.requests().none { it.pub == p && !it.incoming } // a request made by the group itself is accepted silently
        if (viaGroup) db.set("via:$p", "1")
        val c = Contact(id ?: Crypto.idOf(Base64.decode(p, Base64.NO_WRAP)), p, uid ?: before?.uid, user, name, Lan.color(color), true, photo ?: before?.photo)
        db.save(c)
        dirty = true
        db.dropRequest(p)
        if (c.uid == null && online) cloud.command(obj("t" to "find", "username" to c.user))
        if (before?.friend != true && !viaGroup) note(c, "You and $name are friends now. Say hi!")
        tell("t" to "friend", "contact" to contact(c, true), "new" to (isNew && before?.friend != true && !viaGroup))
    }

    private fun note(c: Contact, text: String) {
        val n = Msg(UUID.randomUUID().toString(), c.id, false, "note", text, status = Msg.READ)
        db.add(n)
        tell("t" to "msg", "chat" to c.id, "msg" to message(n))
    }

    private fun unfriend(c: Contact) {
        db.save(c.copy(friend = false, uid = null))
        db.set("gone:${c.pub}", "1")
        c.uid?.let { present -= it }
        tell("t" to "unfriend", "chat" to c.id)
    }

    /** Shown once: the server sends recent news again at every connection. */
    private fun news(m: JSONObject) {
        val key = "news:${m.getLong("at")}"
        if (db.get(key) != null) return
        db.set(key, "1")
        val text = m.getString("text").take(500)
        db.set("news", text)
        tell("t" to "news", "text" to text)
        if (!visible) alerts?.news(text)
    }

    private fun verified(p: String, yes: Boolean) {
        if (yes) db.set("verified", p) else if (db.get("verified") == p) db.set("verified", null)
    }

    private fun keyChanged(c: Contact, p: String) {
        db.save(c.copy(pub = p))
        for (g in db.groups()) if (g.has(c.pub)) db.save(g.copy(members = g.members.map { if (it.pub == c.pub) it.copy(pub = p) else it }, admins = g.admins.map { if (it == c.pub) p else it }))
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
        db.set("gone:$near", null)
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

    // ---------- groups ----------
    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }
    private fun contactId(p: String) = db.byPub(p)?.id ?: Crypto.idOf(Base64.decode(p, Base64.NO_WRAP))
    private fun from(m: Msg) = m.sender?.let { db.byPub(it) } ?: db.contact(m.chat)
    private fun nameOf(p: String?) = p?.let { k -> db.byPub(k)?.name ?: db.groups().flatMap { it.members }.firstOrNull { it.pub == k }?.name }
    private fun inMyGroups(p: String) = !isFriend(p) && db.groups().any { it.has(p) }
    private fun member(c: Contact) = Member(c.pub, c.user, c.name, c.color, System.currentTimeMillis())
    private fun groupNote(g: Group, text: String) {
        val n = Msg(UUID.randomUUID().toString(), g.id, false, "note", text, status = Msg.READ)
        db.add(n)
        tell("t" to "msg", "chat" to g.id, "msg" to message(n))
    }

    /** Members must be friends to reach each other, so their phones add each other. The server joins two requests by itself. */
    private fun befriendMembers(g: Group) {
        for (x in g.members) if (x.pub != pub && !isFriend(x.pub)) cloud.command(obj("t" to "request", "username" to x.user))
    }

    private fun show(g: Group, new: Boolean = false) { dirty = true; tell("t" to "group", "contact" to groupJson(g, new), "new" to new) }

    /** Sends the whole group to its members, and to anyone just removed so their phone knows. */
    private fun push(g: Group, also: List<String> = emptyList()) {
        for (p in g.members.map { it.pub } + also) if (p != pub) db.queue(UUID.randomUUID().toString(), contactId(p), Packet(g.json().put("t", "group")).bytes())
        pump()
    }

    private fun picked(ids: List<String>) = ids.mapNotNull { db.contact(it)?.takeIf { c -> c.friend && c.uid != null } }

    private fun createGroup(name: String, ids: List<String>, answer: (JSONObject) -> Unit) {
        val friends = picked(ids)
        val my = me
        if (my == null || name.isBlank() || friends.isEmpty() || friends.size >= Group.MAX) return answer(obj("ok" to false, "error" to "Give the group a name and pick friends who have online accounts"))
        val now = System.currentTimeMillis()
        val g = Group("g" + Crypto.hex(Box.random(16)), name.trim().take(30), Lan.color(my.color), now, listOf(pub),
            listOf(Member(pub, my.user, my.name, my.color, now)) + friends.map { member(it) })
        db.save(g)
        groupNote(g, "You made this group")
        show(g, true)
        push(g)
        answer(obj("ok" to true, "id" to g.id))
    }

    /** Only admins change a group. */
    private fun changeGroup(m: JSONObject, answer: (JSONObject) -> Unit) {
        val old = db.group(m.getString("chat"))?.takeIf { pub in it.admins } ?: return answer(obj("ok" to false, "error" to "Only an admin can do that"))
        val who = m.optString("pub")
        var g = old
        when (m.getString("c")) {
            "group_add" -> {
                val more = picked(strings(m.getJSONArray("chats"))).filter { !old.has(it.pub) }.map { member(it) }
                if (more.isEmpty() || old.members.size + more.size > Group.MAX) return answer(obj("ok" to false, "error" to "No one to add, or the group is full"))
                g = old.copy(members = old.members + more)
            }
            "group_remove" -> if (who != pub && old.has(who)) g = old.without(who)
            "group_edit" -> g = old.copy(
                name = m.str("name")?.trim()?.take(30)?.ifBlank { null } ?: old.name,
                desc = m.str("desc")?.trim()?.take(200) ?: old.desc,
                only = if (m.has("only")) m.getBoolean("only") else old.only,
                pic = m.str("pic")?.takeIf { it.length <= Group.PIC } ?: old.pic)
            "group_admin" -> if (old.has(who)) g = old.copy(admins = if (m.getBoolean("on")) (old.admins + who).distinct() else (old.admins - who).ifEmpty { old.admins })
        }
        g = g.copy(v = maxOf(old.v + 1, System.currentTimeMillis()))
        db.save(g)
        show(g)
        push(g, old.members.map { it.pub }.filter { !g.has(it) })
        befriendMembers(g)
        answer(obj("ok" to true))
    }

    private fun groupState(c: Contact, j: JSONObject) {
        val g = Group.read(j) ?: return
        val old = db.group(g.id)
        val mine = g.members.firstOrNull { it.pub == pub }
        if (old == null) {
            if (mine == null || c.pub !in g.admins || mine.since <= (db.get("left:${g.id}")?.toLong() ?: -1)) return
            db.save(g)
            askedGroups.removeAll { it.startsWith("${g.id} ") } // if it is ever lost again, asking again must work
            groupNote(g, "${c.name} added you")
            show(g, true)
            askHistory(g, again = true)
        } else {
            if (c.pub !in old.admins || g.v <= old.v) return
            if (mine == null) return forget(old)
            db.save(g)
            show(g)
        }
        befriendMembers(g)
    }

    /** A message for a group this phone never got: ask the sender for it. */
    private fun askForGroup(c: Contact, id: String) {
        if (db.group(id) != null || !askedGroups.add("$id ${c.pub}")) return
        db.queue(UUID.randomUUID().toString(), c.id, Packet(obj("t" to "gask", "g" to id)).bytes())
        pump()
    }

    private fun resendGroup(c: Contact, id: String) {
        val g = db.group(id)?.takeIf { it.has(c.pub) } ?: return
        if (pub in g.admins) db.queue(UUID.randomUUID().toString(), c.id, Packet(g.json().put("t", "group")).bytes())
        // only an admin's word counts about who is in a group, so a member passes the question on
        else for (a in g.admins) db.queue(UUID.randomUUID().toString(), contactId(a), Packet(obj("t" to "gmiss", "g" to id, "to" to c.pub)).bytes())
        pump()
    }

    /** Asks each member once for what they said in this group and this phone never got. */
    private fun askHistory(g: Group, again: Boolean = false) {
        for (x in g.members) {
            if (x.pub == pub) continue
            val done = "ghist:${g.id}:${x.pub}"
            if (again) db.set(done, null) else if (db.get(done) != null) continue
            val id = contactId(x.pub)
            // One question per member waits at a time. After the group was lost it must be a new one: the last may already be answered.
            val name = "h${g.id.take(20)}-${id.take(24)}"
            if (again) db.done(name)
            db.queue(if (again) name + "-" + UUID.randomUUID().toString().take(6) else name, id, Packet(obj("t" to "ghist", "g" to g.id)).bytes())
        }
        pump()
    }

    /** Sends my own messages again, only those written since this member joined. Vanishing and view once ones stay gone. */
    private fun resendHistory(c: Contact, id: String) {
        val since = db.group(id)?.members?.firstOrNull { it.pub == c.pub }?.since ?: return
        fun send(j: JSONObject, blob: ByteArray = Packet.NONE) = db.queue(UUID.randomUUID().toString(), c.id, Packet(j.put("g", id).put("h", true), blob).bytes())
        for (m in db.messages(id, n = HISTORY)) {
            if (!m.mine || m.local || m.status == Msg.FAILED || m.at < since - 60_000 || db.get("once:${m.id}") != null || db.get("exp:${m.id}") != null) continue
            if (m.kind == "text") send(obj("t" to "text", "id" to m.id, "text" to m.text, "q" to m.quote?.let { JSONObject(it) }, "at" to m.at))
            else if (m.kind == "sticker") {
                if (m.text.isNotEmpty()) send(obj("t" to "sticker", "id" to m.id, "s" to m.text, "at" to m.at))
                else if (files.of(m.id).exists()) {
                    val img = files.of(m.id).readBytes()
                    val snd = if (m.name == "sound" && files.thumb(m.id).exists()) files.thumb(m.id).readBytes() else Packet.NONE
                    send(obj("t" to "sticker", "id" to m.id, "img" to img.size, "at" to m.at), img + snd)
                }
            } else if (m.media && files.of(m.id).exists()) {
                val inline = m.size <= INLINE
                val blob = if (inline) files.of(m.id).readBytes() else if (files.thumb(m.id).exists()) files.thumb(m.id).readBytes() else Packet.NONE
                send(obj("t" to "media", "id" to m.id, "kind" to m.kind, "name" to m.name, "size" to m.size, "mime" to m.mime, "dur" to m.dur, "lv" to m.levels, "inline" to inline, "at" to m.at), blob)
            }
        }
        send(obj("t" to "gdone"))
        pump()
    }

    private fun forget(g: Group) {
        db.dropGroup(g.id)
        dirty = true
        alerts?.clear(g.id)
        tell("t" to "unfriend", "chat" to g.id)
    }

    private fun leaveGroup(g: Group) {
        db.set("left:${g.id}", g.members.firstOrNull { it.pub == pub }?.since?.toString())
        for (x in g.members) if (x.pub != pub) db.queue(UUID.randomUUID().toString(), contactId(x.pub), Packet(obj("t" to "gleave", "g" to g.id)).bytes())
        forget(g)
        pump()
    }

    private fun memberLeft(c: Contact, id: String) {
        val old = db.group(id)?.takeIf { it.has(c.pub) } ?: return
        var g = old.without(c.pub)
        if (pub in g.admins) g = g.copy(v = maxOf(old.v + 1, System.currentTimeMillis()))
        db.save(g)
        groupNote(g, "${c.name} left")
        show(g)
        if (pub in g.admins) push(g)
    }

    private fun groupJson(g: Group, msgs: Boolean) = obj("id" to g.id, "name" to g.name, "color" to g.color, "group" to g.members.size, "admin" to (pub in g.admins), "desc" to g.desc, "only" to g.only, "photo" to groupPhoto(g), "on" to false,
        "muted" to (db.get("mute:${g.id}") != null), "locked" to (db.get("lock:${g.id}") != null), "ttl" to ttlOf(g.id), "unread" to db.unread(g.id).count { it.kind != "note" },
        "members" to JSONArray(g.members.map { obj("pub" to it.pub, "name" to (db.byPub(it.pub)?.name ?: it.name), "user" to it.user, "color" to it.color, "photo" to (if (it.pub == pub) me?.photo else faceOf(it.pub)), "admin" to (it.pub in g.admins), "me" to (it.pub == pub)) }),
        "msgs" to if (msgs) JSONArray(db.messages(g.id).map { message(it) }) else null)

    /** The picture travels inside the group, and is kept where profile photos are. */
    private fun groupPhoto(g: Group): String? = try {
        g.pic.takeIf { it.isNotEmpty() }?.let { pic ->
            val id = Crypto.hex(java.security.MessageDigest.getInstance("SHA-256").digest(pic.toByteArray())).take(32)
            files.of("p_$id").let { f -> if (!f.exists()) f.writeBytes(Base64.decode(pic, Base64.DEFAULT)) }
            id
        }
    } catch (e: IllegalArgumentException) { null }

    private fun mayPost(chat: String) = db.group(chat)?.let { !it.only || pub in it.admins } != false

    // ---------- sending ----------
    fun send(chat: String, id: String, text: String, quote: JSONObject?, play: JSONObject? = null) {
        require(validId(id))
        keepPlay(id, play)
        db.transaction {
            db.add(Msg(id, chat, true, "text", text.take(20_000), quote = quote?.toString()))
            queue(chat, obj("t" to "text", "id" to id, "text" to text.take(20_000), "q" to quote, "play" to play, "at" to System.currentTimeMillis()), id = id)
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
    private fun file(m: Msg, once: Boolean = false) {
        val f = files.of(m.id)
        val inline = m.size <= INLINE
        val blob = if (inline) f.readBytes() else if (m.mime.startsWith("image/")) files.preview(f) else if (m.mime.startsWith("video/")) files.videoPreview(f) else Packet.NONE
        if (!inline && blob.isNotEmpty()) files.thumb(m.id).writeBytes(blob)
        val saved = m.copy(got = if (inline) m.size else 0)
        db.transaction {
            db.add(saved)
            queue(m.chat, obj("t" to "media", "id" to m.id, "kind" to m.kind, "name" to m.name, "size" to m.size, "mime" to m.mime, "dur" to m.dur,
                "lv" to m.levels, "inline" to inline, "once" to if (once) true else null, "at" to m.at), blob, m.id)
        }
        tell("t" to "update", "chat" to m.chat, "msg" to message(saved))
    }

    private fun queue(chat: String, j: JSONObject, blob: ByteArray = Packet.NONE, id: String = UUID.randomUUID().toString()) {
        val g = db.group(chat)
        val ttl = ttlOf(chat)
        if (ttl > 0 && j.optString("t") in VANISHING) { j.put("ttl", ttl); expire(j.getString("id"), chat, ttl) }
        if (g == null) db.queue(id, chat, Packet(j, blob).bytes())
        else {
            val body = Packet(j.put("g", chat), blob).bytes()
            g.members.filter { it.pub != pub }.forEachIndexed { i, x -> db.queue("${id}_g$i", contactId(x.pub), body) }
        }
        dirty = true
        loop.post { pump() }
    }

    // ---------- messages that vanish ----------
    private fun ttlOf(chat: String) = db.get("ttl:$chat")?.toIntOrNull() ?: 0
    private fun expire(id: String, chat: String, secs: Int) = db.set("exp:$id", "${System.currentTimeMillis() + secs * 1000L}|$chat")

    private fun setTtl(chat: String, secs: Int) {
        db.set("ttl:$chat", if (secs == 0) null else secs.toString())
        val words = when (secs) { 0 -> "Disappearing messages are off"; 3600 -> "New messages disappear after 1 hour"; 86400 -> "New messages disappear after 24 hours"; else -> "New messages disappear after 7 days" }
        val note = Msg(UUID.randomUUID().toString(), chat, false, "note", words)
        db.add(note)
        tell("t" to "ttl", "chat" to chat, "secs" to secs)
        tell("t" to "msg", "chat" to chat, "msg" to message(note))
    }

    /** Removes messages and stories whose time is over, also those that ran out while the app was closed. */
    fun sweep() {
        val now = System.currentTimeMillis()
        for ((id, v) in db.keys("exp:")) {
            val (at, chat) = v.split('|', limit = 2)
            if (at.toLong() > now) continue
            db.set("exp:$id", null)
            db.set("once:$id", null)
            if (db.msg(id) == null) continue
            db.delete(id); files.delete(id); alerts?.clear(chat); dirty = true
            tell("t" to "remove", "chat" to chat, "id" to id)
        }
        var gone = false
        for ((id, v) in db.keys("story:")) {
            val s = JSONObject(v)
            val from = s.optString("from")
            if (now - s.getLong("at") < DAY && (from.isEmpty() || db.byPub(from)?.friend == true)) continue
            db.set("story:$id", null); files.delete(id); gone = true
        }
        if (gone) tell("t" to "stories", "list" to stories())
    }

    private fun once(chat: String, id: String, p: Picked, answer: (JSONObject) -> Unit) {
        require(validId(id))
        work.execute {
            val jpg = files.wallpaper(p.file) // small enough to travel inside the message, so nothing has to be kept to send it later
            p.file.delete()
            loop.post {
                if (jpg == null || jpg.size > INLINE) return@post answer(obj("ok" to false, "error" to "bad_photo"))
                db.set("once:$id", "sent")
                val f = files.of(id)
                f.writeBytes(jpg)
                file(Msg(id, chat, true, "photo", name = ONCE, size = jpg.size.toLong(), mime = "image/jpeg", path = f.path), once = true)
                f.delete()
                answer(obj("ok" to true))
            }
        }
    }

    // ---------- stories: seen by friends for one day ----------
    private fun story(id: String) = db.get("story:$id")?.let { JSONObject(it) }

    private fun stories() = JSONArray(db.keys("story:").filter { (_, v) -> System.currentTimeMillis() - JSONObject(v).getLong("at") < DAY }.map { (id, v) ->
        val s = JSONObject(v)
        val c = s.optString("from").takeIf { it.isNotEmpty() }?.let { db.byPub(it) }
        obj("id" to id, "chat" to c?.id, "me" to s.optString("from").isEmpty(), "name" to c?.name, "color" to c?.color, "photo" to c?.photo,
            "at" to s.getLong("at"), "text" to s.optString("text"), "bg" to s.optString("color"), "look" to s.str("bg"), "song" to s.str("song"), "title" to s.str("title"), "art" to s.str("art"), "part" to s.optJSONArray("part"), "pin" to s.optJSONArray("pin"), "snd" to files.thumb(id).exists(), "img" to files.of(id).exists(), "seen" to s.optBoolean("seen"), "liked" to s.optBoolean("liked"),
            "likes" to s.optJSONObject("likes")?.let { l -> JSONArray(l.keys().asSequence().map { nameOf(it) ?: "A friend" }.toList()) })
    }.sortedBy { it.getLong("at") })

    /** [snd] is a short sound of the owner's own; [song] is a link to a song, which plays from its own service. */
    private fun addStory(jpg: ByteArray, text: String, color: String, snd: ByteArray, song: String, title: String, bg: String, look2: Array<Pair<String, Any?>> = emptyArray()): Boolean {
        val words = text.trim().take(300)
        if (jpg.isEmpty() && words.isEmpty() || jpg.size > STORY || snd.size > STORY || jpg.size + snd.size > INLINE + 40_000) return false
        val id = UUID.randomUUID().toString()
        val at = System.currentTimeMillis()
        if (jpg.isNotEmpty()) files.of(id).writeBytes(jpg)
        if (snd.isNotEmpty()) files.thumb(id).writeBytes(snd)
        val link = song.takeIf { SONG.matches(it) }
        val look = bg.takeIf { LOOK.matches(it) }
        db.set("story:$id", obj("from" to "", "at" to at, "text" to words, "color" to Lan.color(color), "song" to link, "title" to title.take(80), "bg" to look, *look2).toString())
        toFriends(id, Packet(obj("t" to "story", "id" to id, "at" to at, "text" to words, "color" to Lan.color(color), "song" to link, "title" to title.take(80), "bg" to look, "snd" to snd.size.takeIf { it > 0 }, *look2), jpg + snd))
        tell("t" to "stories", "list" to stories())
        return true
    }

    /** How a song shows on a story: its cover, where the cover sits and how large, and which seconds play. Anything odd is dropped. */
    private fun songLook(j: JSONObject): Array<Pair<String, Any?>> {
        val part = j.optJSONArray("part")?.takeIf { it.length() == 2 && it.optInt(0, -1) in 0..29 && it.optInt(1) in setOf(15, 30) }
        val pin = j.optJSONArray("pin")?.takeIf { it.length() == 3 && it.optDouble(0) in 0.0..1.0 && it.optDouble(1) in 0.0..1.0 && it.optDouble(2) in 0.4..2.5 }
        return arrayOf("art" to j.str("art")?.takeIf { Songs.isArt(it) }, "part" to part, "pin" to pin)
    }

    /** Stories are for friends. People known only from a shared group do not get them. */
    private fun friendsList() = db.contacts().filter { it.friend && db.get("via:${it.pub}") == null }
    private fun toFriends(id: String, p: Packet) {
        friendsList().forEachIndexed { i, c -> db.queue("${id}_s$i", c.id, p.bytes()) }
        loop.post { pump() }
    }

    private fun likeStory(id: String, on: Boolean) {
        val s = story(id) ?: return
        val c = db.byPub(s.optString("from"))?.takeIf { it.friend } ?: return
        db.set("story:$id", s.put("liked", on).toString())
        db.queue(UUID.randomUUID().toString(), c.id, Packet(obj("t" to "slike", "id" to id, "on" to on)).bytes())
        loop.post { pump() }
    }

    // ---------- games: an invitation inside a message, and this week's best among friends ----------
    private fun keepPlay(id: String, play: JSONObject?) {
        val room = play?.optString("id").orEmpty()
        val game = play?.optString("g").orEmpty()
        if (validId(room) && game in GAMES) db.set("play:$id", "$room $game")
    }

    private fun week() = (System.currentTimeMillis() / DAY + 3) / 7 // starts on Monday
    private fun best(game: String, who: String) = db.get("score:$game:$who")?.split(' ')?.takeIf { it[0] == week().toString() }?.get(1)?.toInt() ?: 0

    /** A finished game on this phone. Friends hear about it only when it is this week's best. */
    private fun scored(game: String, n: Int, win: Boolean): JSONObject {
        val had = best(game, "me")
        val now = if (win) had + 1 else n
        if (game !in GAMES || now !in 1..TOP_SCORE || now <= had) return obj("ok" to true, "best" to had)
        db.set("score:$game:me", "${week()} $now")
        toFriends(UUID.randomUUID().toString(), Packet(obj("t" to "score", "game" to game, /* "g" would mean a group */ "n" to now, "w" to week())))
        return obj("ok" to true, "best" to now, "beat" to JSONArray(friendsList().filter { best(game, it.pub) in maxOf(1, had) until now }.map { it.name }))
    }

    private fun scoreFrom(c: Contact, j: JSONObject) {
        val game = j.optString("game")
        val n = j.optInt("n")
        val before = best(game, c.pub)
        if (game !in GAMES || n !in (before + 1)..TOP_SCORE || j.optLong("w") != week() || db.get("via:${c.pub}") != null) return
        db.set("score:$game:${c.pub}", "${week()} $n")
        val mine = best(game, "me")
        if (mine in before until n && mine > 0) arrived(c, Msg(UUID.randomUUID().toString(), c.id, false, "note", "${c.name} beat your score in ${GAMES[game]}: $n to $mine", status = Msg.READ, unread = true))
        tell("t" to "scores")
    }

    private fun scores(): JSONArray {
        val friends = friendsList().associateBy { it.pub }
        return JSONArray(db.keys("score:").mapNotNull { (k, v) ->
            val (game, who) = k.split(':', limit = 2)
            val n = v.split(' ').takeIf { it[0] == week().toString() }?.get(1)?.toInt()
            if (n == null) { db.set("score:$k", null); return@mapNotNull null } // last week is over
            if (who == "me") obj("g" to game, "me" to true, "n" to n) else friends[who]?.let { obj("g" to game, "chat" to it.id, "n" to n) }
        })
    }

    private fun removeStory(id: String) {
        if (story(id)?.optString("from") != "") return
        db.set("story:$id", null); files.delete(id)
        for (i in friendsList().indices) db.done("${id}_s$i")
        toFriends(UUID.randomUUID().toString(), Packet(obj("t" to "unstory", "id" to id)))
        tell("t" to "stories", "list" to stories())
    }

    /** The wallpaper of a chat is the same on both sides, so tell the others. */
    fun shareWall(chat: String, preset: String, jpg: ByteArray = Packet.NONE) {
        loop.post { if (db.group(chat) != null || db.contact(chat) != null) queue(chat, obj("t" to "wall", "w" to preset), jpg) }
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

    private fun quickSender(pub: String) = quick.getOrPut(pub) {
        java.util.concurrent.ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, java.util.concurrent.ArrayBlockingQueue(6), java.util.concurrent.ThreadPoolExecutor.DiscardOldestPolicy())
    }

    private fun base(id: String) = id.replace(PER_MEMBER, "")
    /** A group message counts as delivered when every member has it. */
    private fun delivered(id: String) { val m = base(id); if (db.done(id) && (m == id || !db.pending(m))) status(m, Msg.DELIVERED) }
    private fun status(id: String, st: Int) { if (db.status(id, st)) tell("t" to "status", "id" to id, "st" to st) }

    private fun typing(chat: String, on: Boolean, rec: Boolean) {
        val j = obj("t" to "typing", "on" to on, "rec" to rec)
        val g = db.group(chat) ?: return live(chat, Packet(j))
        if (!mayPost(chat)) return
        j.put("g", g.id)
        for (x in g.members) if (x.pub != pub) live(contactId(x.pub), Packet(j))
    }

    /** Now or never: typing, calls and file pieces are not worth keeping. */
    private fun live(chat: String, p: Packet) {
        val c = db.contact(chat) ?: return
        if (!c.friend) return
        if (lan.sees(c.pub)) (if (p.type == "udp") quickSender(c.pub) else sender(c.pub)).execute { if (!lan.send(c.pub, seal(c, p.bytes()))) loop.post { cloudLive(c, p) } }
        else cloudLive(c, p)
    }

    private fun cloudLive(c: Contact, p: Packet) { if (c.uid != null && c.uid in present) cloud.live(c.uid, UUID.randomUUID().toString(), seal(c, p.bytes())) }

    private fun lanLive(pub: String, p: Packet, done: (Boolean) -> Unit) = sender(pub).execute {
        val ok = lan.send(pub, Crypto.seal(key, Base64.decode(pub, Base64.NO_WRAP), p.bytes()))
        loop.post { done(ok) }
    }

    // ---------- receiving ----------
    override fun cloudFrame(live: Boolean, from: String, id: String, at: Long, sealed: ByteArray) {
        held?.let { if (!live) it += { cloudFrame(false, from, id, at, sealed) }; return }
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
                if (noAccount && p.json.optJSONObject("me")?.optInt("l") == 1 && db.get("gone:${who.pub}") == null) {
                    befriend(db.byPub(who.pub)?.id, who.pub, null, who.user, who.name, who.color, true)
                    return true
                }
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
        if (p.type == "group") return groupState(c, j)
        if (p.type == "gleave") return memberLeft(c, j.optString("g"))
        if (p.type == "gask") return resendGroup(c, j.optString("g"))
        if (p.type == "gmiss") { if (db.group(j.optString("g"))?.let { it.has(c.pub) && pub in it.admins } == true) db.byPub(j.optString("to"))?.let { resendGroup(it, j.optString("g")) }; return }
        // a group packet counts only from someone who is in that group
        val g = j.str("g")?.let { db.group(it)?.takeIf { x -> x.has(c.pub) } ?: return askForGroup(c, it) }
        val chat = g?.id ?: c.id
        val sender = if (g != null) c.pub else null
        fun theirs(m: Msg) = m.chat == chat && !m.mine && (g == null || m.sender == c.pub)
        val old = g != null && j.optBoolean("h") // sent again because this phone missed it
        if (g != null && p.type == "ghist") return resendHistory(c, g.id)
        if (g != null && p.type == "gdone") return db.set("ghist:${g.id}:${c.pub}", "1")
        // an old version showed group messages in the private chat: move such a one to its group
        if (old) db.msg(id)?.takeIf { !it.mine && it.chat == c.id }?.let {
            db.toGroup(id, chat, c.pub)
            tell("t" to "remove", "chat" to c.id, "id" to id)
            tell("t" to "msg", "chat" to chat, "msg" to message(db.msg(id)!!))
        }
        if (g != null && g.only && c.pub !in g.admins && p.type in setOf("text", "media", "sticker", "game")) return
        fun isNew() = if (old) db.msg(id) == null else db.firstTime(id)
        when (p.type) {
            "ttl" -> { val s = j.getInt("s"); if (s in TTLS && s != ttlOf(chat)) setTtl(chat, s) }
            "story" -> if (validId(id) && db.firstTime(id)) {
                val n = j.optInt("snd")
                if (n !in 0..p.blob.size) return
                val jpg = p.blob.copyOf(p.blob.size - n)
                if (System.currentTimeMillis() - time >= DAY || jpg.size > STORY || n > STORY) return
                if (jpg.isNotEmpty() && (jpg.size < 3 || jpg[0] != 0xff.toByte() || jpg[1] != 0xd8.toByte())) return
                if (jpg.isNotEmpty()) files.of(id).writeBytes(jpg)
                if (n > 0) files.thumb(id).writeBytes(p.blob.copyOfRange(jpg.size, p.blob.size))
                db.set("story:$id", obj("from" to c.pub, "at" to minOf(time, System.currentTimeMillis()), "text" to j.optString("text").take(300), "color" to Lan.color(j.optString("color")),
                    "song" to j.optString("song").takeIf { SONG.matches(it) }, "title" to j.optString("title").take(80), "bg" to j.optString("bg").takeIf { LOOK.matches(it) }, *songLook(j)).toString())
                tell("t" to "stories", "list" to stories())
            }
            "slike" -> if (validId(id)) {
                val s = story(id)?.takeIf { it.optString("from").isEmpty() } ?: return
                val likes = s.optJSONObject("likes") ?: JSONObject()
                if (j.optBoolean("on")) likes.put(c.pub, true) else likes.remove(c.pub)
                db.set("story:$id", s.put("likes", likes).toString())
                tell("t" to "stories", "list" to stories())
            }
            "unstory" -> if (validId(id)) {
                db.firstTime(id)
                if (story(id)?.optString("from") == c.pub) { db.set("story:$id", null); files.delete(id); tell("t" to "stories", "list" to stories()) }
            }
            "game" -> if (g == null && validId(id) && db.firstTime(id)) Game.start(j.str("k") ?: "xo", mine = false)?.let { arrived(c, Msg(id, chat, false, "game", it, at = time, status = Msg.READ, unread = true)) }
            "move" -> db.msg(id)?.takeIf { it.chat == chat && it.kind == "game" }?.let {
                val next = Game.move(it.text, false, j.getInt("i")) ?: return
                db.setText(id, next); tell("t" to "update", "chat" to chat, "msg" to message(db.msg(id)!!))
            }
            "wall" -> {
                val jpg = p.blob
                val preset = j.optString("w").take(30)
                if (jpg.isNotEmpty() && (jpg.size > 200_000 || jpg.size < 3 || jpg[0] != 0xff.toByte() || jpg[1] != 0xd8.toByte())) return
                files.setWall(chat, preset, jpg)
                tell("t" to "wallpaper", "chat" to chat, "v" to if (jpg.isEmpty()) 0L else files.wall(chat, "jpg").lastModified(), "preset" to preset)
            }
            "text" -> if (validId(id) && isNew()) { keepPlay(id, j.optJSONObject("play")); arrived(c, Msg(id, chat, false, "text", j.getString("text"), quote = j.optJSONObject("q")?.toString(), at = time, status = Msg.READ, unread = !old, sender = sender)) }
            "score" -> if (g == null) scoreFrom(c, j)
            "media" -> if (validId(id) && isNew()) {
                val inline = j.getBoolean("inline")
                if (inline && j.optBoolean("once")) db.set("once:$id", "new")
                val size = if (inline) p.blob.size.toLong() else j.getLong("size").coerceAtLeast(1)
                val kind = j.getString("kind").takeIf { it in setOf("photo", "file", "voice") } ?: return
                if (inline) files.of(id).writeBytes(p.blob) else if (p.blob.isNotEmpty()) files.thumb(id).writeBytes(p.blob)
                arrived(c, Msg(id, chat, false, kind, name = j.getString("name").take(200), size = size, mime = j.getString("mime").take(100), path = files.of(id).path,
                    got = if (inline) size else 0, dur = j.optInt("dur"), levels = j.str("lv"), at = time, status = Msg.READ, unread = !old, sender = sender))
                if (!inline) want(id)
            }
            "sticker" -> if (validId(id) && isNew()) {
                val n = j.optInt("img")
                val own = n in 1..p.blob.size
                val s = j.optString("s")
                if (!own && !validId(s)) return
                if (own) { files.of(id).writeBytes(p.blob.copyOf(n)); if (p.blob.size > n) files.thumb(id).writeBytes(p.blob.copyOfRange(n, p.blob.size)) }
                arrived(c, Msg(id, chat, false, "sticker", if (own) "" else s, name = if (own && p.blob.size > n) "sound" else "", size = n.toLong(), got = n.toLong(), mime = "image/webp",
                    path = files.of(id).path, at = time, status = Msg.READ, unread = !old, sender = sender))
            }
            "edit" -> db.msg(id)?.takeIf { theirs(it) && it.kind == "text" }?.let {
                val text = j.getString("text").take(20_000)
                if (text.isNotBlank()) { db.edit(id, text); dirty = true; tell("t" to "update", "chat" to chat, "msg" to message(db.msg(id)!!)) }
            }
            "udp" -> tunnels[c.id]?.arrive(p.blob)
            "react" -> db.msg(id)?.takeIf { it.chat == chat }?.let { db.reaction(id, j.str("r")?.take(16)); tell("t" to "react", "chat" to chat, "id" to id, "r" to j.str("r")?.take(16)) }
            "remove" -> if (validId(id)) {
                db.firstTime(id) // if the message itself is still on its way, it must not appear later
                // deleted without a trace: its notification goes too. In a group an admin may delete anyone's message.
                db.msg(id)?.takeIf { theirs(it) || (it.chat == chat && g != null && c.pub in g.admins) }?.let {
                    db.delete(id); db.cancel(id); files.delete(id); alerts?.clear(chat); tell("t" to "remove", "chat" to chat, "id" to id)
                }
            }
            "read" -> { val ids = j.getJSONArray("ids"); for (i in 0 until ids.length()) db.msg(ids.getString(i))?.takeIf { it.chat == c.id && it.mine }?.let { db.done(it.id); status(it.id, Msg.READ) } }
            "typing" -> tell("t" to "typing", "chat" to chat, "on" to j.optBoolean("on"), "rec" to j.optBoolean("rec"), "who" to g?.let { c.name })
            "want" -> give(c, id, j.getLong("off"), j.getInt("n"))
            "piece" -> piece(c, id, j.getLong("off"), p.blob)
            "call" -> {
                val s = j.getJSONObject("s")
                if (s.optString("k") == "ring") {
                    lastRing = s.optString("id")
                    if (lastRing != quieted) alerts?.ring(c, s.optBoolean("video"), visible)
                    if (screen == null && ringing.put(c.id, s.optBoolean("video")) == null) loop.later(50_000) { unseenCallEnded(c) }
                }
                if (s.optString("k") == "hang") { quieted = lastRing; alerts?.stopRinging(); unseenCallEnded(c) }
                if (s.optString("k") == "gring") { // a group call: the notification carries the group's name
                    val group = db.group(s.optString("g"))?.takeIf { it.has(c.pub) } ?: return
                    lastRing = s.optString("id")
                    if (lastRing != quieted) alerts?.ring(Contact(group.id, "", null, "", group.name, group.color, true), s.optBoolean("video"), visible)
                }
                if (s.optString("k") == "gleave" && s.optInt("n") == 0 && s.optString("id") == lastRing) { quieted = lastRing; alerts?.stopRinging() }
                tell("t" to "signal", "chat" to c.id, "s" to s)
            }
        }
        val ttl = j.optInt("ttl")
        if (ttl in TTLS && ttl > 0 && p.type in VANISHING && db.get("exp:$id") == null && db.msg(id)?.let { !it.mine && it.chat == chat } == true) expire(id, chat, ttl)
    }

    private fun arrived(c: Contact, m: Msg) {
        db.add(m)
        dirty = true
        alerts?.changed()
        tell("t" to "msg", "chat" to m.chat, "msg" to message(m)) // a group message belongs to its group, not to the chat with whoever said it
        if (!m.unread) return // old messages coming back make no noise
        if (visible && openChat == m.chat) read(m.chat) else if (db.get("mute:${m.chat}") != null) return else if (visible) alerts?.tone()
        else {
            val g = db.group(m.chat)
            val who = if (g == null) c else Contact(g.id, "", null, "", g.name, g.color, true)
            val news = db.unread(who.id)
            // a locked chat must not show its words on the lock screen
            alerts?.message(who, if (db.get("lock:${m.chat}") != null) news.map { it.copy(kind = "text", text = "New message") }
                else if (g == null) news else news.map { if (it.kind == "text") it.copy(text = "${nameOf(it.sender)}: ${it.text}") else it })
        }
    }

    /** For the home screen: the newest chats, the friends written to most, and what I sent last. Locked chats never show their words. */
    fun glance(): JSONObject {
        fun line(m: Msg, locked: Boolean) = if (locked) "Locked chat" else when (m.kind) { "text" -> m.text; "photo" -> if (m.mime.startsWith("video/")) "Video" else "Photo"; "voice" -> "Voice message"; "file" -> m.name; "sticker" -> "Sticker"; "game" -> "Game"; "call" -> "Call"; else -> "" }.take(90)
        val chats = db.contacts().filter { it.friend && db.get("via:${it.pub}") == null }.map { Triple(it.id, it.name, it.color) } + db.groups().map { Triple(it.id, it.name, it.color) }
        val all = chats.mapNotNull { (id, name, color) ->
            val msgs = db.messages(id, n = 12).filter { it.kind != "note" && db.get("once:${it.id}") == null }
            val last = msgs.lastOrNull() ?: return@mapNotNull null
            val locked = db.get("lock:$id") != null
            val mine = msgs.lastOrNull { it.mine }
            obj("id" to id, "name" to name, "color" to color, "text" to (if (last.mine) "You: " else "") + line(last, locked), "at" to last.at, "unread" to db.unread(id).count { it.kind != "note" },
                "sent" to mine?.let { line(it, locked) }, "sentAt" to mine?.at, "st" to mine?.status)
        }.sortedByDescending { it.getLong("at") }
        return obj("chats" to JSONArray(all.take(6)), "sent" to JSONArray(all.filter { it.has("sent") }.sortedByDescending { it.getLong("sentAt") }.take(4)), "unread" to all.sumOf { it.getInt("unread") })
    }

    /** Sends the newest message to the screen again, after a reply from a notification. */
    fun refresh(chat: String) { db.messages(chat, n = 1).lastOrNull()?.let { tell("t" to "msg", "chat" to chat, "msg" to message(it)) } }

    fun read(chat: String) {
        val ids = db.unread(chat).filter { !it.local }.map { it.id }
        alerts?.clear(chat)
        db.markRead(chat)
        alerts?.changed()
        if (ids.isNotEmpty() && db.group(chat) == null) queue(chat, obj("t" to "read", "ids" to JSONArray(ids)))
        tell("t" to "unread", "chat" to chat, "n" to 0)
    }

    // ---------- large files: the receiver asks for pieces, so a transfer continues where it stopped ----------
    private fun want(id: String) {
        val m = db.msg(id) ?: return
        val c = from(m) ?: return
        pulls[id] = System.currentTimeMillis()
        live(c.id, Packet(obj("t" to "want", "id" to id, "off" to m.got, "n" to WINDOW)))
    }

    private fun pull() {
        val now = System.currentTimeMillis()
        for (m in db.unfinished()) {
            val c = from(m) ?: continue
            if (reachable(c) && now - (pulls[m.id] ?: 0) > 6000) want(m.id)
        }
    }

    private fun give(c: Contact, id: String, off: Long, n: Int) {
        val m = db.msg(id)?.takeIf { it.mine && (it.chat == c.id || db.group(it.chat)?.has(c.pub) == true) && it.media } ?: return
        if (off !in 0..m.size) return
        if (off > m.got) { db.got(id, off); tell("t" to "progress", "chat" to m.chat, "id" to id, "got" to off, "size" to m.size) }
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
        val m = db.msg(id)?.takeIf { !it.mine && (it.chat == c.id || it.sender == c.pub) && it.media } ?: return
        if (off != m.got || b.isEmpty() || off + b.size > m.size) return // a repeat, or a gap that the next request closes
        RandomAccessFile(files.of(id), "rw").use { it.seek(off); it.write(b) }
        val got = off + b.size
        db.got(id, got)
        pulls[id] = System.currentTimeMillis()
        tell("t" to "progress", "chat" to m.chat, "id" to id, "got" to got, "size" to m.size)
        if (got == m.size || (got / PIECE) % WINDOW == 0L) want(id)
        if (got == m.size) { pulls.remove(id); db.msg(id)?.let { tell("t" to "update", "chat" to m.chat, "msg" to message(it)) } }
    }

    // ---------- who is reachable ----------
    private fun reachable(c: Contact) = lan.sees(c.pub) || (online && c.uid in present)

    private fun peersChanged() {
        if (db.get("online") == "1") noAccount = false
        for (p in lan.peers()) {
            joinNearby(p.profile)
            val c = db.byPub(p.profile.pub) ?: continue
            if (p.profile.photo != null && p.profile.photo != c.photo) c.copy(photo = p.profile.photo).let { db.save(it); tell("t" to "contact", "contact" to contact(it, false)) }
        }
        tell("t" to "peers", "list" to peersJson())
        contactsChanged()
        val now = lan.peers().map { it.profile.pub }.toSet()
        if ((now - nearIds).isNotEmpty()) { pump(); pull() }
        nearIds = now
    }

    private fun contactsChanged() {
        for (c in db.contacts()) if (c.friend) {
            val now = reachable(c) to lan.sees(c.pub)
            if (shownPresence.put(c.id, now) != now) tell("t" to "presence", "chat" to c.id, "on" to now.first, "near" to now.second)
        }
    }

    // ---------- what the screen gets ----------
    private fun person(p: Profile) = obj("user" to p.user, "name" to p.name, "color" to p.color, "photo" to p.photo)
    private fun request(r: Request) = obj("pub" to r.pub, "user" to r.user, "name" to r.name, "color" to r.color)
    private fun peersJson() = JSONArray(lan.peers().map { p -> person(p.profile).put("photo", p.profile.photo ?: db.byPub(p.profile.pub)?.photo).put("pub", p.profile.pub).put("chat", db.byPub(p.profile.pub)?.takeIf { it.friend }?.id) })
    private fun contact(c: Contact, msgs: Boolean) = obj("id" to c.id, "user" to c.user, "name" to c.name, "color" to c.color, "verified" to (db.get("verified") == c.pub), "via" to (db.get("via:${c.pub}") != null), "on" to reachable(c), "near" to lan.sees(c.pub), "muted" to (db.get("mute:${c.id}") != null), "locked" to (db.get("lock:${c.id}") != null), "ttl" to ttlOf(c.id), "unread" to db.unread(c.id).count { it.kind != "note" }, "photo" to c.photo,
        "safety" to Crypto.safetyNumber(key.pub, Base64.decode(c.pub, Base64.NO_WRAP)), "msgs" to if (msgs) JSONArray(db.messages(c.id).map { message(it) }) else null)

    private fun message(m: Msg) = obj("id" to m.id, "me" to m.mine, "k" to m.kind, "text" to m.text, "name" to m.name, "size" to m.size, "mime" to m.mime, "got" to m.got, "dur" to m.dur,
        "once" to db.get("once:${m.id}"), "lv" to m.levels?.let { JSONArray(it) }, "q" to m.quote?.let { JSONObject(it) }, "at" to m.at, "ed" to m.edited, "who" to m.sender?.let { nameOf(it) }, "by" to m.sender, "play" to (if (m.kind == "text") db.get("play:${m.id}")?.split(' ')?.let { obj("id" to it[0], "g" to it[1]) } else null), "st" to m.status, "r" to m.reaction, "thumb" to files.thumb(m.id).exists(), "here" to (m.kind != "photo" && m.kind != "file" && m.kind != "voice" || files.of(m.id).exists()))

    companion object {
        const val INLINE = 180 * 1024
        const val HISTORY = 100
        private const val STORY = 200_000
        /** The only song links that are kept; anything else in a story is dropped. */
        val SONG = Regex("https://(open\\.spotify\\.com/track/[A-Za-z0-9]{10,30}|play\\.anghami\\.com/song/[0-9]{1,15}|audio-ssl\\.itunes\\.apple\\.com/itunes-assets/[A-Za-z0-9/_.-]{10,220}\\.m4a)")
        private val LOOK = Regex("[a-z]{2,12}")
        private val GAMES = mapOf("fly" to "Sky Rider", "maze" to "Labyrinth", "tower" to "Sky Tower", "snakes" to "Snake Party", "slash" to "Fruit Slash", "zombies" to "Buzz Strike, zombies",
            "strike" to "Buzz Strike wins", "kart" to "Buzz GP wins", "penalty" to "Penalties wins", "ludo" to "Ludo wins", "tanks" to "Tank Town wins", "hockey" to "Neon Hockey wins")
        private const val TOP_SCORE = 999_999
        const val ONCE = "View once photo"
        private const val DAY = 24 * 3600_000L
        private val TTLS = setOf(0, 3600, 86400, 604800)
        private val VANISHING = setOf("text", "media", "sticker", "game")
        private const val PART = 240 * 1024
        const val QR = "buzz:1:"
        private val PER_MEMBER = Regex("_g\\d+$")
        private val PHOTO_ID = Regex("[0-9a-f]{32}")
        const val PIECE = 128 * 1024
        const val WINDOW = 8
    }
}
