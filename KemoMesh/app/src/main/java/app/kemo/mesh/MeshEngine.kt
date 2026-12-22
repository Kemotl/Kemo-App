package app.kemo.mesh

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.util.Base64
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

data class Contact(
    val id: String,
    val name: String,
    val username: String,
    val pub: String,          // base64 of the 32-byte public key
    val friend: Boolean
)

data class Msg(
    val id: String,
    val mine: Boolean,
    val kind: String,          // text | image | voice | file
    val text: String,          // message text, or the file name
    val path: String? = null,
    val size: Long = 0,
    val progress: Float = 1f,  // 0..1 while sending
    val failed: Boolean = false,
    val time: Long = System.currentTimeMillis()
)

/**
 * Everything the app does lives here, not in the screen, so it keeps working
 * (through MeshService) when the app is closed.
 */
class MeshEngine private constructor(private val ctx: Context) {

    companion object {
        @Volatile
        private var inst: MeshEngine? = null

        fun get(context: Context): MeshEngine =
            inst ?: synchronized(this) {
                inst ?: MeshEngine(context.applicationContext).also { inst = it }
            }
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, _ -> })
    private val prefs = ctx.getSharedPreferences("mesh", Context.MODE_PRIVATE)
    private val store = Store(ctx)

    val identity: Crypto.KeyPair = IdentityStore.load(ctx)
    val myId: String = Crypto.idOf(identity.pub)

    val myName = MutableStateFlow(prefs.getString("name", null) ?: Build.MODEL)
    val username = MutableStateFlow(prefs.getString("username", "") ?: "")
    val googleEmail = MutableStateFlow(prefs.getString("gmail", "") ?: "")
    val serverUrl = MutableStateFlow(prefs.getString("server", null) ?: Config.DEFAULT_SERVER_URL)

    val contacts = MutableStateFlow(loadContacts())
    val messages = MutableStateFlow(loadChats())
    val online = MutableStateFlow<Set<String>>(emptySet())
    val unread = MutableStateFlow<Map<String, Int>>(emptyMap())
    val playing = MutableStateFlow<String?>(null)
    val notice = MutableStateFlow<String?>(null)
    val openRequest = MutableStateFlow<String?>(null)

    @Volatile var appVisible = false
    @Volatile private var openChat: String? = null
    @Volatile private var idToken: String? = null

    private val outbox = Outbox(File(ctx.filesDir, "outbox.json"))
    private val lan = LanTransport(ctx, myId, myName.value, username.value, identity.pub)
    private val relay = RelayTransport(identity, { displayName() }, { username.value }, { idToken })
    private val router = MeshRouter(myId, listOf(relay, lan), outbox) { env -> onIncoming(env) }
    private val recorder = VoiceRecorder(ctx)
    private var player: MediaPlayer? = null
    private var started = false
    private var chatsJob: Job? = null

    val pending: StateFlow<Set<String>> = outbox.pendingIds
    val relayState: StateFlow<String> = relay.state

    private class Incoming(val total: Int, val file: File) {
        val raf = RandomAccessFile(file, "rw")
        val got = HashSet<Int>()
    }

    private val incoming = ConcurrentHashMap<String, Incoming>()

    init {
        if (username.value.isNotEmpty()) startNetworking()
    }

    private fun displayName(): String = myName.value.ifBlank { Build.MODEL }

    // ---------- networking ----------

    private fun startNetworking() {
        synchronized(this) {
            if (started) return
            started = true
        }
        router.attach(scope)
        scope.launch {
            try {
                lan.start()
            } catch (e: Exception) {
                notice.value = "الشبكة المحلية مش شغالة"
            }
        }
        relay.setUrl(serverUrl.value)
        updateWatch()
        scope.launch { pollLoop() }
        scope.launch { flushLoop() }
        scope.launch {
            relay.state.collect { s ->
                if (s == "error:username_taken") notice.value = "اليوزر ده محجوز على السيرفر. غيّره من تاب أنا"
            }
        }
    }

    private suspend fun pollLoop() {
        while (true) {
            try {
                val infos = lan.peerInfos()
                for (i in infos) upsertContact(i.id, i.name, i.username, i.pub, null)
                online.value = infos.map { it.id }.toSet() + relay.peers()
            } catch (e: Exception) {
                // keep going
            }
            delay(1500)
        }
    }

    private suspend fun flushLoop() {
        while (true) {
            delay(20_000)
            try {
                router.flush()
            } catch (e: Exception) {
                // keep going
            }
        }
    }

    private fun updateWatch() {
        relay.watch(contacts.value.keys)
    }

    // ---------- profile ----------

    fun setName(n: String) {
        myName.value = n
        lan.myName = n.ifBlank { Build.MODEL }
        prefs.edit().putString("name", n).apply()
    }

    fun setProfile(name: String, user: String): Boolean {
        val u = user.trim().lowercase()
        if (!Regex("^[a-z0-9_.]{3,20}$").matches(u)) return false
        setName(name.ifBlank { Build.MODEL })
        val changed = username.value != u
        username.value = u
        lan.myUsername = u
        prefs.edit().putString("username", u).apply()
        if (started) {
            if (changed) relay.reconnect()
        } else {
            startNetworking()
        }
        return true
    }

    fun setServer(raw: String) {
        var u = raw.trim().trimEnd('/')
        if (u.startsWith("https://")) u = "wss://" + u.removePrefix("https://")
        else if (u.startsWith("http://")) u = "ws://" + u.removePrefix("http://")
        else if (u.isNotEmpty() && !u.startsWith("ws://") && !u.startsWith("wss://")) u = "wss://$u"
        serverUrl.value = u
        prefs.edit().putString("server", u).apply()
        if (started) relay.setUrl(u)
        notice.value = if (u.isEmpty()) "الأونلاين اتقفل" else "بيتصل بالسيرفر..."
    }

    fun setGoogle(token: String, email: String) {
        idToken = token
        googleEmail.value = email
        prefs.edit().putString("gmail", email).apply()
        if (started) relay.reconnect()
    }

    fun toast(s: String) { notice.value = s }
    fun clearNotice() { notice.value = null }

    fun setOpenChat(id: String?) {
        openChat = id
        if (id != null) {
            unread.update { it - id }
            Notifier.cancel(ctx, id)
        }
    }

    // ---------- contacts & friends ----------

    private fun upsertContact(id: String, name: String, user: String, pub: ByteArray, friend: Boolean?) {
        if (id == myId || pub.size != 32 || Crypto.idOf(pub) != id) return
        val b64 = Base64.encodeToString(pub, Base64.NO_WRAP)
        var changed = false
        contacts.update { m ->
            val old = m[id]
            val nu = Contact(
                id,
                name.ifBlank { old?.name ?: "؟" },
                user.ifBlank { old?.username ?: "" },
                b64,
                friend ?: old?.friend ?: false
            )
            if (old != nu) {
                changed = true
                m + (id to nu)
            } else {
                m
            }
        }
        if (changed) {
            saveContactsSoon()
            updateWatch()
        }
    }

    fun addFriend(c: Contact) {
        contacts.update { m -> m + (c.id to c.copy(friend = true)) }
        saveContactsSoon()
        updateWatch()
        notice.value = "اتضاف ${c.name}"
    }

    fun removeFriend(id: String) {
        contacts.update { m ->
            val c = m[id]
            if (c == null) m else m + (id to c.copy(friend = false))
        }
        saveContactsSoon()
    }

    fun addFriendByUsername(raw: String) {
        val u = raw.trim().removePrefix("@").lowercase()
        if (!Regex("^[a-z0-9_.]{3,20}$").matches(u)) {
            notice.value = "اكتب اسم مستخدم صح (3 لـ 20 حرف إنجليزي)"
            return
        }
        if (u == username.value) {
            notice.value = "ده اليوزر بتاعك انت"
            return
        }
        scope.launch {
            val known = contacts.value.values.firstOrNull { it.username == u }
            if (known != null) {
                addFriend(known)
                return@launch
            }
            if (relay.state.value != "online") {
                notice.value = "مش متصل بالسيرفر. اكتب عنوانه في تاب أنا"
                return@launch
            }
            val r = relay.find(u)
            if (r == null) {
                notice.value = "مش لاقي @$u. لازم يكون فتح التطبيق وهو متصل بنفس السيرفر"
                return@launch
            }
            val id = r.optString("id")
            val pub = try {
                Base64.decode(r.optString("pub"), Base64.NO_WRAP)
            } catch (e: Exception) {
                ByteArray(0)
            }
            upsertContact(id, r.optString("name"), r.optString("user"), pub, true)
            val c = contacts.value[id]
            if (c != null) notice.value = "اتضاف ${c.name}" else notice.value = "رد السيرفر مش سليم"
        }
    }

    fun safetyNumber(id: String): String? {
        val c = contacts.value[id] ?: return null
        return try {
            Crypto.safetyNumber(identity.pub, Base64.decode(c.pub, Base64.NO_WRAP))
        } catch (e: Exception) {
            null
        }
    }

    // ---------- sending ----------

    private fun addMsg(peer: String, m: Msg) {
        messages.update { all -> all + (peer to (all[peer].orEmpty() + m)) }
        saveChatsSoon()
    }

    private fun updateMsg(peer: String, id: String, persist: Boolean = false, f: (Msg) -> Msg) {
        messages.update { all -> all + (peer to all[peer].orEmpty().map { if (it.id == id) f(it) else it }) }
        if (persist) saveChatsSoon()
    }

    private fun hasMsg(peer: String, id: String): Boolean = messages.value[peer]?.any { it.id == id } == true

    private fun pubOf(id: String): ByteArray? {
        val c = contacts.value[id] ?: return null
        return try {
            Base64.decode(c.pub, Base64.NO_WRAP)
        } catch (e: Exception) {
            null
        }
    }

    fun sendText(to: String, text: String) {
        val clean = text.trim().take(20000)
        if (clean.isEmpty()) return
        val theirPub = pubOf(to)
        if (theirPub == null) {
            notice.value = "مفيش مفتاح تشفير للشخص ده لسه"
            return
        }
        val msgId = UUID.randomUUID().toString()
        addMsg(to, Msg(msgId, true, "text", clean))
        scope.launch {
            try {
                val sealed = Crypto.seal(identity, theirPub, encodeText(clean))
                router.send(to, sealed, msgId)
            } catch (e: Exception) {
                updateMsg(to, msgId, true) { it.copy(failed = true) }
            }
        }
    }

    fun sendUri(to: String, uri: Uri, kind: String) {
        scope.launch {
            val r = Media.importUri(ctx, uri)
            if (r == null) {
                notice.value = "مقدرتش أقرا الملف"
                return@launch
            }
            sendFile(to, r.first, r.second, kind, null)
        }
    }

    fun startRecording(): Boolean = recorder.start()

    fun stopRecording(send: Boolean, to: String) {
        val f = recorder.stop()
        if (send && f != null) sendFile(to, f, "voice.m4a", "voice", null)
        else if (send) notice.value = "التسجيل قصير أوي"
    }

    fun retry(peer: String, m: Msg) {
        val p = m.path ?: return
        val f = File(p)
        if (!f.exists()) {
            notice.value = "الملف مش موجود"
            return
        }
        sendFile(peer, f, m.text, m.kind, m.id)
    }

    private fun sendFile(to: String, file: File, displayName: String, kind: String, existingId: String?) {
        val theirPub = pubOf(to)
        if (theirPub == null) {
            notice.value = "مفيش مفتاح تشفير للشخص ده لسه"
            return
        }
        val msgId = existingId ?: UUID.randomUUID().toString()
        val size = file.length()
        if (existingId == null) {
            addMsg(to, Msg(msgId, true, kind, displayName, file.absolutePath, size, progress = 0f))
        } else {
            updateMsg(to, msgId) { it.copy(progress = 0f, failed = false) }
        }
        scope.launch {
            val total = maxOf(1, ((size + Media.CHUNK - 1) / Media.CHUNK).toInt())
            var ok = true
            try {
                RandomAccessFile(file, "r").use { raf ->
                    val buf = ByteArray(Media.CHUNK)
                    for (i in 0 until total) {
                        raf.seek(i.toLong() * Media.CHUNK)
                        val n = raf.read(buf)
                        val data = if (n < buf.size) buf.copyOf(maxOf(n, 0)) else buf
                        val sealed = Crypto.seal(
                            identity, theirPub,
                            encodeChunk(msgId, kind, displayName, i, total, size, data)
                        )
                        var sent = false
                        for (attempt in 1..3) {
                            if (router.sendDirect(to, sealed)) {
                                sent = true
                                break
                            }
                            delay(700)
                        }
                        if (!sent) {
                            ok = false
                            break
                        }
                        updateMsg(to, msgId) { it.copy(progress = (i + 1f) / total) }
                    }
                }
            } catch (e: Exception) {
                ok = false
            }
            if (ok) updateMsg(to, msgId, true) { it.copy(progress = 1f, failed = false) }
            else updateMsg(to, msgId, true) { it.copy(failed = true) }
        }
    }

    // ---------- receiving ----------

    private fun onIncoming(env: Envelope) {
        try {
            val op = Crypto.open(identity, env.payload) ?: return
            if (Crypto.idOf(op.senderPub) != env.from) return     // the sender must own the id it claims
            DataInputStream(ByteArrayInputStream(op.plaintext)).use { d ->
                val type = d.readByte().toInt()
                val name = d.readUTF()
                val user = d.readUTF()
                upsertContact(env.from, name, user, op.senderPub, null)
                when (type) {
                    0 -> {
                        val text = d.readUTF()
                        receive(env.from, Msg(env.id, false, "text", text), text.take(120))
                    }
                    1 -> {
                        val fileId = d.readUTF()
                        val kind = d.readUTF()
                        val fileName = d.readUTF()
                        val index = d.readInt()
                        val total = d.readInt()
                        val size = d.readLong()
                        val len = d.readInt()
                        if (len < 0 || len > Media.CHUNK) return
                        val data = ByteArray(len)
                        d.readFully(data)
                        onChunk(env.from, fileId, kind, fileName, index, total, size, data)
                    }
                }
            }
        } catch (e: Exception) {
            // ignore malformed messages
        }
    }

    private fun onChunk(
        from: String, fileId: String, kind: String, fileName: String,
        index: Int, total: Int, size: Long, data: ByteArray
    ) {
        if (total <= 0 || total > 1_000_000 || index < 0 || index >= total) return
        if (hasMsg(from, fileId)) return
        val inc = incoming.getOrPut(fileId) {
            Incoming(total, File(Media.mediaDir(ctx), fileId + "_" + fileName.replace('/', '_')))
        }
        var done = false
        synchronized(inc) {
            if (inc.got.add(index)) {
                inc.raf.seek(index.toLong() * Media.CHUNK)
                inc.raf.write(data)
                if (inc.got.size == inc.total) {
                    inc.raf.close()
                    done = true
                }
            }
        }
        if (done) {
            incoming.remove(fileId)
            val preview = when (kind) {
                "image" -> "📷 صورة"
                "voice" -> "🎤 رسالة صوتية"
                else -> "📎 $fileName"
            }
            receive(from, Msg(fileId, false, kind, fileName, inc.file.absolutePath, size), preview)
        }
    }

    private fun receive(peer: String, m: Msg, preview: String) {
        if (hasMsg(peer, m.id)) return                // replayed or duplicate
        addMsg(peer, m)
        val viewing = appVisible && openChat == peer
        if (!viewing) {
            unread.update { it + (peer to ((it[peer] ?: 0) + 1)) }
            Notifier.message(ctx, peer, contacts.value[peer]?.name ?: "رسالة جديدة", preview)
        }
    }

    // ---------- playback & saving ----------

    fun togglePlay(path: String) {
        if (playing.value == path) {
            stopPlay()
            return
        }
        stopPlay()
        try {
            val p = MediaPlayer()
            p.setDataSource(path)
            p.prepare()
            p.setOnCompletionListener { stopPlay() }
            p.start()
            player = p
            playing.value = path
        } catch (e: Exception) {
            stopPlay()
            notice.value = "مقدرتش أشغل الصوت"
        }
    }

    private fun stopPlay() {
        runCatching { player?.stop() }
        runCatching { player?.release() }
        player = null
        playing.value = null
    }

    fun saveToDownloads(m: Msg) {
        val p = m.path ?: return
        scope.launch {
            val ok = Media.saveToDownloads(ctx, File(p), m.text)
            notice.value = if (ok) "اتحفظ في التنزيلات (KemoMesh)" else "مقدرتش أحفظ الملف"
        }
    }

    // ---------- wire format (this is what gets encrypted) ----------

    private fun encodeText(text: String): ByteArray {
        val b = ByteArrayOutputStream()
        DataOutputStream(b).use {
            it.writeByte(0)
            it.writeUTF(displayName())
            it.writeUTF(username.value)
            it.writeUTF(text)
        }
        return b.toByteArray()
    }

    private fun encodeChunk(
        fileId: String, kind: String, fileName: String,
        index: Int, total: Int, size: Long, data: ByteArray
    ): ByteArray {
        val b = ByteArrayOutputStream(data.size + 256)
        DataOutputStream(b).use {
            it.writeByte(1)
            it.writeUTF(displayName())
            it.writeUTF(username.value)
            it.writeUTF(fileId)
            it.writeUTF(kind)
            it.writeUTF(fileName)
            it.writeInt(index)
            it.writeInt(total)
            it.writeLong(size)
            it.writeInt(data.size)
            it.write(data)
        }
        return b.toByteArray()
    }

    // ---------- persistence ----------

    private fun loadContacts(): Map<String, Contact> {
        val s = store.read("contacts.json") ?: return emptyMap()
        return try {
            val arr = JSONArray(s)
            val out = LinkedHashMap<String, Contact>()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val id = o.getString("id")
                out[id] = Contact(id, o.optString("name"), o.optString("user"), o.getString("pub"), o.optBoolean("friend"))
            }
            out
        } catch (e: Exception) {
            emptyMap()
        }
    }

    private fun saveContactsSoon() {
        scope.launch {
            val arr = JSONArray()
            for (c in contacts.value.values) {
                arr.put(
                    JSONObject().put("id", c.id).put("name", c.name).put("user", c.username)
                        .put("pub", c.pub).put("friend", c.friend)
                )
            }
            store.write("contacts.json", arr.toString())
        }
    }

    private fun loadChats(): Map<String, List<Msg>> {
        val s = store.read("chats.json") ?: return emptyMap()
        return try {
            val root = JSONObject(s)
            val out = HashMap<String, List<Msg>>()
            for (peer in root.keys()) {
                val arr = root.getJSONArray(peer)
                val list = ArrayList<Msg>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val path = if (o.has("path")) o.getString("path") else null
                    val unfinished = o.optBoolean("unfinished")
                    list.add(
                        Msg(
                            o.getString("id"), o.getBoolean("mine"), o.getString("kind"), o.getString("text"),
                            path, o.optLong("size"), 1f, o.optBoolean("failed") || unfinished, o.optLong("time")
                        )
                    )
                }
                out[peer] = list
            }
            out
        } catch (e: Exception) {
            emptyMap()
        }
    }

    private fun saveChatsSoon() {
        chatsJob?.cancel()
        chatsJob = scope.launch {
            delay(700)
            val root = JSONObject()
            for ((peer, list) in messages.value) {
                val arr = JSONArray()
                for (m in list.takeLast(1000)) {
                    val o = JSONObject().put("id", m.id).put("mine", m.mine).put("kind", m.kind).put("text", m.text)
                        .put("size", m.size).put("failed", m.failed).put("time", m.time)
                        .put("unfinished", m.progress < 1f && !m.failed)
                    if (m.path != null) o.put("path", m.path)
                    arr.put(o)
                }
                root.put(peer, arr)
            }
            store.write("chats.json", root.toString())
        }
    }
}
