package app.kemo.mesh

import android.content.Context
import android.net.wifi.WifiManager
import android.util.Base64
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class PeerInfo(val id: String, val name: String, val username: String, val pub: ByteArray)

/**
 * Works on the same Wi-Fi / hotspot, even if there is no internet:
 *  - UDP broadcast every 2s to discover nearby devices (id, name, username, tcp port, public key)
 *  - TCP to deliver messages and file chunks
 * A device is only accepted if its id equals the hash of the public key it announces.
 */
class LanTransport(
    private val context: Context,
    private val myId: String,
    initialName: String,
    initialUsername: String,
    private val myPub: ByteArray
) : Transport {

    override val name = "LAN"
    override val priority = 1
    override val canRelay = true
    override var onReceive: ((peerId: String, data: ByteArray) -> Unit)? = null
    override var onPeerUp: ((peerId: String) -> Unit)? = null

    @Volatile
    var myName: String = initialName

    @Volatile
    var myUsername: String = initialUsername

    private class Peer(
        val id: String,
        val name: String,
        val username: String,
        val pub: ByteArray,
        val ip: String,
        val port: Int,
        val lastSeen: Long
    )

    private val known = ConcurrentHashMap<String, Peer>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, _ -> })
    private var server: ServerSocket? = null
    private var udp: DatagramSocket? = null
    private var lock: WifiManager.MulticastLock? = null
    private val pubB64: String = Base64.encodeToString(myPub, Base64.NO_WRAP)

    fun peerInfos(): List<PeerInfo> = known.values.map { PeerInfo(it.id, it.name, it.username, it.pub) }

    override fun peers(): Set<String> = known.keys.toSet()

    override suspend fun start() {
        try {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            lock = wm.createMulticastLock("kemo-mesh").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (e: Exception) {
            // no Wi-Fi service: broadcast may still work on some devices
        }
        val ss = ServerSocket(0)
        server = ss
        val sock = DatagramSocket(null as SocketAddress?)
        sock.reuseAddress = true
        sock.broadcast = true
        sock.bind(InetSocketAddress(DISCOVERY_PORT))
        udp = sock

        scope.launch { acceptLoop(ss) }
        scope.launch { listenLoop(sock) }
        scope.launch { beaconLoop(sock, ss.localPort) }
        scope.launch { pruneLoop() }
    }

    override suspend fun stop() { close() }

    fun close() {
        runCatching { server?.close() }
        runCatching { udp?.close() }
        runCatching { lock?.release() }
        scope.cancel()
    }

    override suspend fun send(peerId: String, data: ByteArray, volatile: Boolean): Boolean = withContext(Dispatchers.IO) {
        val p = known[peerId] ?: return@withContext false
        try {
            Socket().use { s ->
                s.connect(InetSocketAddress(p.ip, p.port), 3000)
                val out = DataOutputStream(BufferedOutputStream(s.getOutputStream(), 64 * 1024))
                out.writeUTF(myId)
                out.writeInt(data.size)
                out.write(data)
                out.flush()
            }
            true
        } catch (e: Exception) {
            false
        }
    }

    // ---- internals ----

    private fun clean(s: String, max: Int): String = s.replace('|', ' ').replace('\n', ' ').take(max)

    private suspend fun beaconLoop(sock: DatagramSocket, tcpPort: Int) {
        while (!sock.isClosed) {
            val n = clean(myName.ifBlank { "?" }, 24)
            val u = clean(myUsername, 20)
            val msg = "KEMO3|$myId|$n|$u|$tcpPort|$pubB64".toByteArray()
            for (addr in broadcastAddresses()) {
                try {
                    sock.send(DatagramPacket(msg, msg.size, addr, DISCOVERY_PORT))
                } catch (e: Exception) {
                    // interface may be down
                }
            }
            delay(2000)
        }
    }

    private fun listenLoop(sock: DatagramSocket) {
        val buf = ByteArray(1024)
        while (!sock.isClosed) {
            val p = DatagramPacket(buf, buf.size)
            try {
                sock.receive(p)
            } catch (e: Exception) {
                break
            }
            val parts = String(p.data, 0, p.length).split("|")
            if (parts.size != 6 || parts[0] != "KEMO3" || parts[1] == myId) continue
            val port = parts[4].toIntOrNull() ?: continue
            val ip = p.address?.hostAddress ?: continue
            val pub = runCatching { Base64.decode(parts[5], Base64.NO_WRAP) }.getOrNull() ?: continue
            if (pub.size != 32 || Crypto.idOf(pub) != parts[1]) continue     // id must match the key
            val id = parts[1]
            val isNew = !known.containsKey(id)
            known[id] = Peer(id, parts[2], parts[3], pub, ip, port, System.currentTimeMillis())
            if (isNew) onPeerUp?.invoke(id)
        }
    }

    private suspend fun pruneLoop() {
        while (true) {
            delay(3000)
            val now = System.currentTimeMillis()
            known.values.removeIf { now - it.lastSeen > 10_000 }
        }
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (!ss.isClosed) {
            val c = try {
                ss.accept()
            } catch (e: Exception) {
                break
            }
            scope.launch { handleClient(c) }
        }
    }

    private fun handleClient(c: Socket) {
        try {
            c.use { s ->
                s.soTimeout = 15_000
                val inp = DataInputStream(BufferedInputStream(s.getInputStream(), 64 * 1024))
                val from = inp.readUTF()
                val n = inp.readInt()
                if (n < 0 || n > MAX_FRAME) return
                val data = ByteArray(n)
                inp.readFully(data)
                onReceive?.invoke(from, data)
            }
        } catch (e: Exception) {
            // bad or interrupted connection: drop it
        }
    }

    private fun broadcastAddresses(): List<InetAddress> {
        val out = mutableListOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
        try {
            val nis = NetworkInterface.getNetworkInterfaces() ?: return out
            for (ni in Collections.list(nis)) {
                if (!ni.isUp || ni.isLoopback) continue
                for (ia in ni.interfaceAddresses) {
                    ia.broadcast?.let { out.add(it) }
                }
            }
        } catch (e: Exception) {
            // keep what we have
        }
        return out
    }

    companion object {
        const val DISCOVERY_PORT = 45454
        const val MAX_FRAME = 64 * 1024 * 1024
    }
}
