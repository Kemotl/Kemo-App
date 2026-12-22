package app.kemo.mesh

import android.util.Base64
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/** Relays never read the payload: it is already end-to-end encrypted (Crypto.seal). */
class Envelope(
    val id: String = UUID.randomUUID().toString(),
    val from: String,
    val to: String,
    val ttl: Int = 8,
    val createdAt: Long = System.currentTimeMillis(),
    val payload: ByteArray
) {
    fun hop() = Envelope(id, from, to, ttl - 1, createdAt, payload)

    fun encode(): ByteArray {
        val bos = ByteArrayOutputStream()
        DataOutputStream(bos).use {
            it.writeUTF(id); it.writeUTF(from); it.writeUTF(to)
            it.writeInt(ttl); it.writeLong(createdAt)
            it.writeInt(payload.size); it.write(payload)
        }
        return bos.toByteArray()
    }

    companion object {
        fun decode(data: ByteArray): Envelope = DataInputStream(ByteArrayInputStream(data)).use {
            val id = it.readUTF(); val from = it.readUTF(); val to = it.readUTF()
            val ttl = it.readInt(); val ts = it.readLong()
            val size = it.readInt()
            require(size >= 0 && size <= data.size)
            val payload = ByteArray(size).also { b -> it.readFully(b) }
            Envelope(id, from, to, ttl, ts, payload)
        }
    }
}

/** Every radio/network implements this. The router doesn't care which one carries the bytes. */
interface Transport {
    val name: String
    val priority: Int                 // lower = preferred (Relay 0, LAN 1)
    val canRelay: Boolean             // true: may be used to pass other people's envelopes along (mesh hop)
    var onReceive: ((peerId: String, data: ByteArray) -> Unit)?
    var onPeerUp: ((peerId: String) -> Unit)?
    suspend fun start()
    suspend fun stop()
    fun peers(): Set<String>
    /** volatile = do not keep or retry; fail right away if the peer is not reachable (used for file chunks). */
    suspend fun send(peerId: String, data: ByteArray, volatile: Boolean = false): Boolean
}

/** Pending envelopes. Saved to disk so they survive closing the app. */
class Outbox(private val file: File? = null) {
    class Entry(val env: Envelope, val sentTo: MutableSet<String> = ConcurrentHashMap.newKeySet())

    private val map = ConcurrentHashMap<String, Entry>()
    val pendingIds = MutableStateFlow<Set<String>>(emptySet())

    init {
        load()
        pendingIds.value = map.keys.toSet()
    }

    fun put(e: Envelope, alreadySentTo: String? = null) {
        val entry = Entry(e)
        if (alreadySentTo != null) entry.sentTo.add(alreadySentTo)
        if (map.putIfAbsent(e.id, entry) == null) changed()
    }

    fun remove(id: String) {
        if (map.remove(id) != null) changed()
    }

    fun all(): List<Entry> = map.values.toList()

    fun expire(maxAgeMs: Long) {
        val now = System.currentTimeMillis()
        if (map.values.removeIf { now - it.env.createdAt > maxAgeMs }) changed()
    }

    private fun changed() {
        pendingIds.value = map.keys.toSet()
        save()
    }

    @Synchronized
    private fun save() {
        val f = file ?: return
        try {
            val arr = JSONArray()
            for (e in map.values) {
                val env = e.env
                arr.put(
                    JSONObject()
                        .put("id", env.id).put("from", env.from).put("to", env.to)
                        .put("ttl", env.ttl).put("at", env.createdAt)
                        .put("p", Base64.encodeToString(env.payload, Base64.NO_WRAP))
                )
            }
            val tmp = File(f.parentFile, f.name + ".tmp")
            tmp.writeText(arr.toString())
            tmp.renameTo(f)
        } catch (e: Exception) {
            // best effort
        }
    }

    private fun load() {
        val f = file ?: return
        try {
            if (!f.exists()) return
            val arr = JSONArray(f.readText())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val env = Envelope(
                    o.getString("id"), o.getString("from"), o.getString("to"),
                    o.getInt("ttl"), o.getLong("at"), Base64.decode(o.getString("p"), Base64.NO_WRAP)
                )
                map[env.id] = Entry(env)
            }
        } catch (e: Exception) {
            // corrupt file: start empty
        }
    }
}

class MeshRouter(
    private val myId: String,
    private val transports: List<Transport>,
    private val outbox: Outbox = Outbox(),
    private val onDeliver: (Envelope) -> Unit
) {
    private val seen = ConcurrentHashMap<String, Long>()
    private val maxAgeMs = 7L * 24 * 3600 * 1000
    private val flushing = AtomicBoolean(false)
    private val again = AtomicBoolean(false)

    fun attach(scope: CoroutineScope) {
        transports.forEach { t ->
            t.onReceive = { peer, data ->
                if (handle(peer, data)) scope.launch { flush() }     // relay what we just stored
            }
            t.onPeerUp = { _ -> scope.launch { flush() } }
        }
    }

    /** Store and send. The id is also the id of the chat message, so the UI can show "pending". */
    suspend fun send(to: String, payload: ByteArray, id: String = UUID.randomUUID().toString()) {
        val env = Envelope(id = id, from = myId, to = to, payload = payload)
        seen[env.id] = System.currentTimeMillis()      // never process our own message if it echoes back
        outbox.put(env)
        flush()
    }

    /** Send right now to a directly reachable peer, without storing. Used for big media chunks. */
    suspend fun sendDirect(to: String, payload: ByteArray): Boolean {
        val env = Envelope(from = myId, to = to, ttl = 1, payload = payload)
        seen[env.id] = System.currentTimeMillis()
        val bytes = env.encode()
        // local network first (fast and free), then the internet relay
        for (t in transports.sortedByDescending { it.priority }) {
            if (to in t.peers() && t.send(to, bytes, true)) return true
        }
        return false
    }

    /** Call on: new message, peer appeared, network changed, and every few seconds. */
    suspend fun flush() {
        again.set(true)
        while (true) {
            if (!flushing.compareAndSet(false, true)) return
            try {
                while (again.getAndSet(false)) {
                    outbox.expire(maxAgeMs)
                    pruneSeen()
                    for (entry in outbox.all()) route(entry)
                }
            } finally {
                flushing.set(false)
            }
            if (!again.get()) return
        }
    }

    private fun pruneSeen() {
        if (seen.size < 5000) return
        val cutoff = System.currentTimeMillis() - 24L * 3600 * 1000
        seen.values.removeIf { it < cutoff }
    }

    /** Returns true if the envelope was stored for forwarding. */
    private fun handle(fromPeer: String, data: ByteArray): Boolean {
        val env = runCatching { Envelope.decode(data) }.getOrNull() ?: return false
        if (seen.putIfAbsent(env.id, System.currentTimeMillis()) != null) return false   // dedupe
        if (env.to == myId) {
            onDeliver(env)
            return false
        }
        if (env.ttl <= 0) return false
        outbox.put(env.hop(), alreadySentTo = fromPeer)   // store-and-forward: keep until a route appears
        return true
    }

    private suspend fun route(entry: Outbox.Entry) {
        val env = entry.env
        val bytes = env.encode()
        val ordered = transports.sortedBy { it.priority }
        // 1) direct peer on the best transport
        for (t in ordered) {
            if (env.to in t.peers() && t.send(env.to, bytes, false)) {
                outbox.remove(env.id)
                return
            }
        }
        // 2) otherwise hand it to every nearby neighbour we haven't tried yet (controlled flooding)
        if (env.ttl <= 0) return
        for (t in ordered) {
            if (!t.canRelay) continue
            for (p in t.peers()) {
                if (p in entry.sentTo) continue
                if (t.send(p, bytes, false)) entry.sentTo.add(p)
            }
        }
    }
}
