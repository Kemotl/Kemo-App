package app.kemo.mesh

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SQLiteOpenHelper

data class Contact(
    val id: String, val pub: String, val uid: String?, val user: String, val name: String, val color: String, val friend: Boolean, val photo: String? = null
)

data class Request(val pub: String, val uid: String?, val user: String, val name: String, val color: String, val incoming: Boolean, val lan: Boolean)

data class Msg(
    val id: String, val chat: String, val mine: Boolean, val kind: String, val text: String = "",
    val name: String = "", val size: Long = 0, val mime: String = "", val path: String? = null, val got: Long = 0,
    val dur: Int = 0, val levels: String? = null, val quote: String? = null, val at: Long = System.currentTimeMillis(),
    val status: Int = WAITING, val reaction: String? = null, val unread: Boolean = false, val edited: Boolean = false,
    val sender: String? = null // in a group: whose message it is (their public key)
) {
    val media get() = kind == "photo" || kind == "file" || kind == "voice"
    val local get() = kind == "note" || kind == "call" // written by this phone, never sent
    val complete get() = !media || got >= size

    companion object {
        const val FAILED = -1
        const val WAITING = 0
        const val SENT = 1
        const val DELIVERED = 2
        const val READ = 3
    }
}

class Outgoing(val id: String, val chat: String, val body: ByteArray, val stored: Boolean)

/** Everything on the phone, encrypted with SQLCipher. Used only from the engine's thread. */
class Db(ctx: Context, name: String, key: ByteArray) : SQLiteOpenHelper(ctx, "$name.db", rawKey(key), null, 4, 1, null, null, false) {

    override fun onCreate(db: SQLiteDatabase) {
        for (s in SCHEMA) db.execSQL(s)
    }

    override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) {
        if (from < 2) db.execSQL("ALTER TABLE contacts ADD COLUMN photo TEXT")
        if (from < 3) db.execSQL("ALTER TABLE messages ADD COLUMN edited INTEGER NOT NULL DEFAULT 0")
        if (from < 4) db.execSQL("ALTER TABLE messages ADD COLUMN sender TEXT")
    }

    private fun <T> list(sql: String, vararg a: Any?, f: (Cursor) -> T): List<T> =
        readableDatabase.rawQuery(sql, *a).use { c -> buildList { while (c.moveToNext()) add(f(c)) } }

    private fun run(sql: String, vararg a: Any?) = writableDatabase.execSQL(sql, a)

    private fun changed(sql: String, vararg a: Any?): Boolean {
        run(sql, *a)
        return list("SELECT changes()") { it.getInt(0) }.first() > 0
    }

    fun <T> transaction(f: () -> T): T {
        val db = writableDatabase
        db.beginTransaction()
        try {
            return f().also { db.setTransactionSuccessful() }
        } finally {
            db.endTransaction()
        }
    }

    // ---- settings ----
    fun get(k: String): String? = list("SELECT v FROM kv WHERE k = ?", k) { it.getString(0) }.firstOrNull()
    fun set(k: String, v: String?) = if (v == null) run("DELETE FROM kv WHERE k = ?", k) else run("INSERT OR REPLACE INTO kv VALUES (?, ?)", k, v)

    fun keys(prefix: String) = list("SELECT k, v FROM kv WHERE k >= ? AND k < ?", prefix, prefix + "\uffff") { it.getString(0).removePrefix(prefix) to it.getString(1) }
    // Groups carry their picture, so they are read once and kept: every message of every chat asks for them.
    private var groupCache: LinkedHashMap<String, Group>? = null
    private fun groupMap() = groupCache ?: LinkedHashMap<String, Group>().also { m ->
        list("SELECT v FROM kv WHERE k LIKE 'group:%' ORDER BY k") { Group.read(org.json.JSONObject(it.getString(0))) }.filterNotNull().forEach { g -> m[g.id] = g }
        groupCache = m
    }
    fun groups() = groupMap().values.toList()
    fun group(id: String) = groupMap()[id]
    fun save(g: Group) { set("group:${g.id}", g.json().toString()); groupCache = null }
    fun dropGroup(id: String) = transaction { groupCache = null; set("group:$id", null); run("DELETE FROM messages WHERE chat = ?", id) }

    // ---- contacts ----
    private fun contact(c: Cursor) = Contact(c.getString(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5), c.getInt(6) == 1, c.getString(7))
    private val contactCols = "id, pub, uid, user, name, color, friend, photo"
    fun contacts() = list("SELECT $contactCols FROM contacts ORDER BY created") { contact(it) }
    fun contact(id: String) = list("SELECT $contactCols FROM contacts WHERE id = ?", id) { contact(it) }.firstOrNull()
    fun byPub(pub: String) = list("SELECT $contactCols FROM contacts WHERE pub = ?", pub) { contact(it) }.firstOrNull()
    fun byUid(uid: String) = list("SELECT $contactCols FROM contacts WHERE uid = ?", uid) { contact(it) }.firstOrNull()
    fun save(c: Contact) = run(
        "INSERT INTO contacts (id, pub, uid, user, name, color, friend, photo, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(id) DO UPDATE SET pub = excluded.pub, uid = excluded.uid, user = excluded.user, name = excluded.name, color = excluded.color, friend = excluded.friend, photo = excluded.photo",
        c.id, c.pub, c.uid, c.user, c.name, c.color, if (c.friend) 1 else 0, c.photo, System.currentTimeMillis()
    )

    // ---- friend requests ----
    fun requests() = list("SELECT pub, uid, user, name, color, incoming, lan FROM requests ORDER BY at") {
        Request(it.getString(0), it.getString(1), it.getString(2), it.getString(3), it.getString(4), it.getInt(5) == 1, it.getInt(6) == 1)
    }
    fun save(r: Request) = run(
        "INSERT OR REPLACE INTO requests (pub, uid, user, name, color, incoming, lan, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        r.pub, r.uid, r.user, r.name, r.color, if (r.incoming) 1 else 0, if (r.lan) 1 else 0, System.currentTimeMillis()
    )
    fun dropRequest(pub: String) = run("DELETE FROM requests WHERE pub = ?", pub)
    fun dropOnlineRequests() = run("DELETE FROM requests WHERE lan = 0 AND incoming = 1")

    // ---- messages ----
    private val msgCols = "id, chat, mine, kind, text, name, size, mime, path, got, dur, levels, quote, at, status, reaction, unread, edited, sender"
    private fun msg(c: Cursor) = Msg(
        c.getString(0), c.getString(1), c.getInt(2) == 1, c.getString(3), c.getString(4), c.getString(5), c.getLong(6), c.getString(7),
        c.getString(8), c.getLong(9), c.getInt(10), c.getString(11), c.getString(12), c.getLong(13), c.getInt(14), c.getString(15), c.getInt(16) == 1, c.getInt(17) == 1, c.getString(18)
    )
    fun msg(id: String) = list("SELECT $msgCols FROM messages WHERE id = ?", id) { msg(it) }.firstOrNull()
    fun messages(chat: String, before: Long = Long.MAX_VALUE, n: Int = 60) =
        list("SELECT $msgCols FROM messages WHERE chat = ? AND at < ? ORDER BY at DESC, rowid DESC LIMIT ?", chat, before, n) { msg(it) }.reversed()
    fun unread(chat: String) = list("SELECT $msgCols FROM messages WHERE chat = ? AND unread = 1 ORDER BY at", chat) { msg(it) }
    fun unfinished() = list("SELECT $msgCols FROM messages WHERE mine = 0 AND got < size AND kind IN ('photo', 'file', 'voice') ORDER BY at") { msg(it) }
    fun add(m: Msg) {
        val v = ContentValues()
        v.put("id", m.id); v.put("chat", m.chat); v.put("mine", if (m.mine) 1 else 0); v.put("kind", m.kind); v.put("text", m.text)
        v.put("name", m.name); v.put("size", m.size); v.put("mime", m.mime); v.put("path", m.path); v.put("got", m.got); v.put("dur", m.dur)
        v.put("levels", m.levels); v.put("quote", m.quote); v.put("at", m.at); v.put("status", m.status); v.put("reaction", m.reaction)
        v.put("unread", if (m.unread) 1 else 0); v.put("edited", if (m.edited) 1 else 0); v.put("sender", m.sender)
        writableDatabase.insertOrThrow("messages", null, v)
    }
    fun status(id: String, st: Int) = changed("UPDATE messages SET status = ? WHERE id = ? AND status < ?", st, id, st)
    fun failed(id: String) = run("UPDATE messages SET status = ${Msg.FAILED} WHERE id = ?", id)
    fun reaction(id: String, r: String?) = run("UPDATE messages SET reaction = ? WHERE id = ?", r, id)
    fun edit(id: String, text: String) = run("UPDATE messages SET text = ?, edited = 1 WHERE id = ?", text, id)
    /** Words in messages and file names. % and _ are searched as ordinary letters. */
    fun search(chat: String, q: String): List<Msg> {
        val like = "%" + q.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
        return list("SELECT $msgCols FROM messages WHERE chat = ? AND ((kind = 'text' AND text LIKE ? ESCAPE '!') OR (kind IN ('file', 'photo') AND name LIKE ? ESCAPE '!')) ORDER BY at DESC LIMIT 100", chat, like, like) { msg(it) }
    }
    /** The same in every chat, newest first. Locked chats stay out of it. */
    fun searchAll(q: String): List<Msg> {
        val like = "%" + q.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
        return list("SELECT $msgCols FROM messages WHERE kind = 'text' AND text LIKE ? ESCAPE '!' AND NOT EXISTS (SELECT 1 FROM kv WHERE k = 'lock:' || chat) ORDER BY at DESC LIMIT 12", like) { msg(it) }
    }
    fun shared(chat: String) = list("SELECT $msgCols FROM messages WHERE chat = ? AND (kind IN ('photo', 'file') OR (kind = 'text' AND (text LIKE '%http://%' OR text LIKE '%https://%'))) ORDER BY at DESC LIMIT 300", chat) { msg(it) }
    fun setText(id: String, text: String) = run("UPDATE messages SET text = ? WHERE id = ?", text, id)
    fun got(id: String, n: Long) = run("UPDATE messages SET got = ? WHERE id = ?", n, id)
    fun markRead(chat: String) = run("UPDATE messages SET unread = 0 WHERE chat = ? AND unread = 1", chat)
    fun toGroup(id: String, chat: String, sender: String) = run("UPDATE messages SET chat = ?, sender = ? WHERE id = ?", chat, sender, id)
    fun delete(id: String) = run("DELETE FROM messages WHERE id = ?", id)

    // ---- things already handled, so a repeat is ignored ----
    fun firstTime(id: String) = changed("INSERT OR IGNORE INTO seen VALUES (?, ?)", id, System.currentTimeMillis())
    fun forgetOldSeen() = run("DELETE FROM seen WHERE at < ?", System.currentTimeMillis() - 60L * 24 * 3600_000)

    // ---- waiting to be delivered ----
    fun queue(id: String, chat: String, body: ByteArray) =
        run("INSERT OR IGNORE INTO outbox (id, chat, body, at, stored) VALUES (?, ?, ?, ?, 0)", id, chat, body, System.currentTimeMillis())
    fun outbox() = list("SELECT id, chat, body, stored FROM outbox WHERE chat IN (SELECT id FROM contacts WHERE friend = 1) ORDER BY stored, at, rowid LIMIT 200") { Outgoing(it.getString(0), it.getString(1), it.getBlob(2), it.getInt(3) == 1) }
    fun waitingFor(id: String) = list("SELECT chat FROM outbox WHERE id = ?", id) { it.getString(0) }.firstOrNull()
    fun stored(id: String) = run("UPDATE outbox SET stored = 1 WHERE id = ?", id)
    fun resendAll() = run("UPDATE outbox SET stored = 0")
    fun resend(chat: String) = run("UPDATE outbox SET stored = 0 WHERE chat = ?", chat)
    fun done(id: String) = changed("DELETE FROM outbox WHERE id = ?", id)

    // a group message has one entry per member: "<id>_g<n>"
    fun pending(id: String) = list("SELECT 1 FROM outbox WHERE id LIKE ? ESCAPE '!' LIMIT 1", id.replace("_", "!_") + "!_g%") { 1 }.isNotEmpty()
    fun cancel(id: String) = run("DELETE FROM outbox WHERE id = ? OR id LIKE ? ESCAPE '!'", id, id.replace("_", "!_") + "!_g%")

    fun wipe() = transaction { groupCache = null; for (t in listOf("kv", "contacts", "requests", "messages", "seen", "outbox")) run("DELETE FROM $t") }

    companion object {
        init { System.loadLibrary("sqlcipher") }

        /** The key is already 32 random bytes, so SQLCipher is told to use it as is instead of stretching it like a password. */
        private fun rawKey(k: ByteArray) = ("x'" + Crypto.hex(k) + "'").toByteArray()

        private val SCHEMA = listOf(
            "CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)",
            "CREATE TABLE contacts (id TEXT PRIMARY KEY, pub TEXT NOT NULL UNIQUE, uid TEXT UNIQUE, user TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, friend INTEGER NOT NULL, created INTEGER NOT NULL, photo TEXT)",
            "CREATE TABLE requests (pub TEXT PRIMARY KEY, uid TEXT, user TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, incoming INTEGER NOT NULL, lan INTEGER NOT NULL, at INTEGER NOT NULL)",
            "CREATE TABLE messages (id TEXT PRIMARY KEY, chat TEXT NOT NULL, mine INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL, " +
                "path TEXT, got INTEGER NOT NULL, dur INTEGER NOT NULL, levels TEXT, quote TEXT, at INTEGER NOT NULL, status INTEGER NOT NULL, reaction TEXT, unread INTEGER NOT NULL, edited INTEGER NOT NULL DEFAULT 0, sender TEXT)",
            "CREATE INDEX messages_chat ON messages(chat, at)",
            "CREATE INDEX messages_unread ON messages(chat) WHERE unread = 1",
            "CREATE TABLE seen (id TEXT PRIMARY KEY, at INTEGER NOT NULL)",
            "CREATE TABLE outbox (id TEXT PRIMARY KEY, chat TEXT NOT NULL, body BLOB NOT NULL, at INTEGER NOT NULL, stored INTEGER NOT NULL)"
        )
    }
}
