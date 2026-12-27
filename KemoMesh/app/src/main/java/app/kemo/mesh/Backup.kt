package app.kemo.mesh

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import org.json.JSONArray
import org.json.JSONObject

/** The encrypted copy of all chats that lets a new phone continue. Large files stay out; friends' phones send those again. */
class Backup(private val db: Db, private val files: Files, private val key: ByteArray) {

    fun make(): ByteArray {
        val chats = db.contacts()
        val groups = db.groups()
        val msgs = (chats.map { it.id } + groups.map { it.id }).flatMap { db.messages(it, n = 1500) }
            .filter { db.get("exp:${it.id}") == null && db.get("once:${it.id}") == null } // what is meant to vanish stays out
        val out = ByteArrayOutputStream()
        DataOutputStream(GZIPOutputStream(out)).use { d ->
            val j = obj("v" to 1, "contacts" to JSONArray(chats.map { obj("id" to it.id, "pub" to it.pub, "uid" to it.uid, "user" to it.user, "name" to it.name, "color" to it.color, "friend" to it.friend, "photo" to it.photo) }),
                "msgs" to JSONArray(msgs.map { m ->
                    obj("id" to m.id, "chat" to m.chat, "mine" to m.mine, "kind" to m.kind, "text" to m.text, "name" to m.name, "size" to m.size, "mime" to m.mime, "dur" to m.dur,
                        "levels" to m.levels, "quote" to m.quote, "at" to m.at, "status" to m.status, "reaction" to m.reaction, "unread" to m.unread, "edited" to m.edited, "sender" to m.sender)
                }), "calls" to db.get("calls"), "groups" to JSONArray(groups.map { it.json() })).toString().toByteArray()
            d.writeInt(j.size)
            d.write(j)
            var room = LIMIT
            for (m in msgs.asReversed()) for (f in listOf(files.of(m.id), files.thumb(m.id))) { // newest first, while there is room
                if (!f.exists() || f.length() > Engine.INLINE || room < f.length()) continue
                if (f == files.of(m.id) && !m.complete) continue
                room -= f.length()
                d.writeUTF(f.name)
                d.writeInt(f.length().toInt())
                d.write(f.readBytes())
            }
            d.writeUTF("")
        }
        return Box.close(key, out.toByteArray())
    }

    /** Adds what is missing. Never replaces or deletes anything that is already on the phone. */
    fun restore(box: ByteArray) {
        val plain = Box.open(key, box) ?: throw java.io.IOException("the backup does not belong to this account")
        DataInputStream(GZIPInputStream(ByteArrayInputStream(plain))).use { d ->
            val j = JSONObject(String(ByteArray(d.readInt()).also { d.readFully(it) }))
            while (true) {
                val name = d.readUTF()
                if (name.isEmpty()) break
                val b = ByteArray(d.readInt()).also { d.readFully(it) }
                val f = if (name.endsWith(".t")) files.thumb(name.removeSuffix(".t")) else files.of(name)
                if (!f.exists()) f.writeBytes(b)
            }
            db.transaction {
                val cs = j.getJSONArray("contacts")
                for (i in 0 until cs.length()) cs.getJSONObject(i).let { c ->
                    if (db.contact(c.getString("id")) == null && db.byPub(c.getString("pub")) == null)
                        db.save(Contact(c.getString("id"), c.getString("pub"), c.str("uid"), c.getString("user"), c.getString("name"), c.getString("color"), c.getBoolean("friend"), c.str("photo")))
                }
                val ms = j.getJSONArray("msgs")
                for (i in 0 until ms.length()) ms.getJSONObject(i).let { m ->
                    val id = m.getString("id")
                    if (db.msg(id) != null) return@let
                    val size = m.getLong("size")
                    db.add(Msg(id, m.getString("chat"), m.getBoolean("mine"), m.getString("kind"), m.getString("text"), m.getString("name"), size, m.getString("mime"), files.of(id).path,
                        if (files.of(id).exists()) size else 0, m.getInt("dur"), m.str("levels"), m.str("quote"), m.getLong("at"), m.getInt("status"), m.str("reaction"), m.getBoolean("unread"), m.optBoolean("edited"), m.str("sender")))
                    db.firstTime(id)
                }
                val gs = j.optJSONArray("groups") ?: JSONArray()
                for (i in 0 until gs.length()) Group.read(gs.getJSONObject(i))?.let { if (db.group(it.id) == null) db.save(it) }
                if (db.get("calls") == null) db.set("calls", j.str("calls"))
            }
        }
    }

    private companion object { const val LIMIT = 6L * 1024 * 1024 }
}
