package app.kemo.mesh

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.util.Base64
import android.util.Log
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.concurrent.thread
import org.json.JSONObject

class Profile(val pub: String, val user: String, val name: String, val color: String, val photo: String? = null, val local: Boolean = false)

/**
 * Phones on the same Wi-Fi or hotspot, with no internet.
 *
 * Finding each other: every phone announces itself by broadcast. Many hotspots deliver broadcasts in one direction only,
 * so a phone that hears an announcement also answers that phone directly, and a phone that receives a message learns
 * where to reply. One working direction is therefore enough.
 *
 * Delivery: one TCP connection per frame. The receiver answers 1 after the frame is safely handled.
 */
class Lan(
    private val ctx: Context,
    private val myPub: String,
    private val profile: () -> Profile?,
    private val port: Int = PORT,
    private val targets: List<InetSocketAddress>? = null, // tests replace the broadcast with fixed addresses
    private val onPeers: () -> Unit,
    private val onFrame: (ByteArray, InetAddress, Int) -> Boolean
) {
    class Peer(val profile: Profile, val ip: InetAddress, val port: Int, val seen: Long)

    private val peers = ConcurrentHashMap<String, Peer>()
    private val answered = ConcurrentHashMap<String, Long>()
    private val incoming = Executors.newCachedThreadPool()
    @Volatile private var running = false
    @Volatile private var udp: DatagramSocket? = null
    @Volatile private var server: ServerSocket? = null
    @Volatile private var wifi: Pair<Network, LinkProperties?>? = null
    @Volatile var fast = true // announce often while the app is on screen
    private val connectivity = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val lock = (ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).createMulticastLock("buzz").apply { setReferenceCounted(false) }

    // A Wi-Fi without internet is not the default network while mobile data is on, so its sockets must be bound to it by hand.
    private val wifiWatch = object : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(network: Network, p: LinkProperties) { wifi = network to p }
        override fun onLost(network: Network) { if (wifi?.first == network) wifi = null }
    }

    fun start() {
        running = true
        lock.acquire()
        connectivity.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), wifiWatch)
        thread(name = "lan-tcp", isDaemon = true) { keepTrying("tcp") { accept() } }
        thread(name = "lan-udp", isDaemon = true) { keepTrying("udp") { listen() } }
        thread(name = "lan-announce", isDaemon = true) { announce() }
    }

    fun stop() {
        running = false
        runCatching { connectivity.unregisterNetworkCallback(wifiWatch) }
        runCatching { udp?.close() }
        runCatching { server?.close() }
        incoming.shutdownNow()
        if (lock.isHeld) lock.release()
    }

    fun peers(): List<Peer> = peers.values.toList()
    fun sees(pub: String) = peers.containsKey(pub)

    /** Blocking. True only when the other phone confirmed it. */
    fun send(pub: String, frame: ByteArray): Boolean {
        val p = peers[pub] ?: return false
        return try {
            Socket().use { s ->
                bind(p.ip) { it.bindSocket(s) }
                s.connect(InetSocketAddress(p.ip, p.port), 3000)
                s.soTimeout = 15_000
                DataOutputStream(s.getOutputStream().buffered(64 * 1024)).run {
                    write(MAGIC)
                    writeShort(server?.localPort ?: 0)
                    writeInt(frame.size)
                    write(frame)
                    flush()
                }
                s.getInputStream().read() == 1
            }
        } catch (e: Exception) {
            peers.remove(pub, p) // gone or unreachable; the next announcement brings it back
            onPeers()
            false
        }
    }

    /** Called when a message from this key was opened successfully, which proves who is at that address. */
    fun learn(p: Profile, ip: InetAddress, port: Int) {
        if (port !in 1..65535 || p.pub == myPub) return
        val old = peers.put(p.pub, Peer(p, ip, port, System.currentTimeMillis()))
        if (old == null || old.ip != ip || old.port != port) onPeers()
    }

    private fun bind(ip: InetAddress, f: (Network) -> Unit) {
        val (net, link) = wifi ?: return
        if (link?.linkAddresses?.any { sameSubnet(it.address, ip, it.prefixLength) } == true) f(net)
    }

    private fun sameSubnet(a: InetAddress, b: InetAddress, bits: Int): Boolean {
        val x = a.address
        val y = b.address
        if (x.size != y.size) return false
        return (0 until bits).all { (x[it / 8].toInt() shr (7 - it % 8)) and 1 == (y[it / 8].toInt() shr (7 - it % 8)) and 1 }
    }

    private fun keepTrying(what: String, f: () -> Unit) {
        while (running) {
            try { f() } catch (e: Exception) { if (running) Log.w("buzz", "local network $what stopped, trying again", e) }
            if (running) Thread.sleep(2000)
        }
    }

    private fun accept() {
        val ss = try { ServerSocket(port) } catch (e: java.net.BindException) { ServerSocket(0) } // the port travels with every announcement
        server = ss
        ss.use { while (running) { val c = it.accept(); incoming.execute { receive(c) } } }
    }

    private fun receive(c: Socket) {
        try {
            c.use { s ->
                s.soTimeout = 15_000
                val i = DataInputStream(s.getInputStream().buffered(64 * 1024))
                val magic = ByteArray(MAGIC.size).also { i.readFully(it) }
                if (!magic.contentEquals(MAGIC)) return
                val port = i.readUnsignedShort()
                val n = i.readInt()
                if (n !in 1..MAX_FRAME) return
                val frame = ByteArray(n).also { i.readFully(it) }
                val ok = try { onFrame(frame, s.inetAddress, port) } catch (e: Exception) { if (running) Log.w("buzz", "could not take a frame", e); false }
                s.getOutputStream().write(if (ok) 1 else 0) // on 0 the sender keeps it and tries again
            }
        } catch (e: java.io.IOException) {
            // the sender left or timed out; it keeps the message and tries again
        }
    }

    private fun listen() {
        DatagramSocket(null).use { s ->
            s.reuseAddress = true
            s.broadcast = true
            s.bind(InetSocketAddress(port))
            udp = s
            val p = DatagramPacket(ByteArray(1024), 1024)
            while (running) {
                p.length = 1024
                s.receive(p)
                heard(p)
            }
        }
    }

    private fun heard(p: DatagramPacket) {
        val m = try { JSONObject(String(p.data, 0, p.length)) } catch (e: org.json.JSONException) { return }
        if (m.optInt("buzz") != 1) return
        val pub = m.optString("k")
        if (pub == myPub || runCatching { Base64.decode(pub, Base64.NO_WRAP).size }.getOrNull() != 32) return
        val who = Profile(pub, m.optString("u").take(20), m.optString("n").take(30), color(m.optString("c")), m.optString("i").takeIf { it.length == 32 && it.all { c -> c in "0123456789abcdef" } }, m.optInt("l") == 1)
        val now = System.currentTimeMillis()
        learn(who, p.address, m.optInt("p"))
        if (!m.optBoolean("r") && now - (answered[pub] ?: 0) > 1500) { // answer once, never answer an answer
            answered[pub] = now
            val b = hello(true) ?: return
            val to = InetSocketAddress(p.address, p.port)
            runCatching { udp?.send(DatagramPacket(b, b.size, to)) }
        }
    }

    private fun hello(reply: Boolean): ByteArray? {
        val me = profile() ?: return null
        val tcp = server?.localPort ?: return null
        return obj("buzz" to 1, "k" to me.pub, "u" to me.user, "n" to me.name, "c" to me.color, "i" to me.photo, "p" to tcp, "r" to reply, "l" to if (me.local) 1 else null).toString().toByteArray()
    }

    private fun announce() {
        while (running) {
            hello(false)?.let { b ->
                for (t in targets ?: broadcasts()) try {
                    // a socket bound to the Wi-Fi, for when mobile data is the default network
                    val net = wifi?.takeIf { (_, l) -> l?.linkAddresses?.any { sameSubnet(it.address, t.address, it.prefixLength) } == true }?.first
                    if (net == null) udp?.send(DatagramPacket(b, b.size, t))
                    else DatagramSocket(null).use { s ->
                        s.reuseAddress = true
                        s.broadcast = true
                        s.bind(InetSocketAddress(port)) // same port, so answers reach the listener
                        net.bindSocket(s)
                        s.send(DatagramPacket(b, b.size, t))
                    }
                } catch (e: java.io.IOException) {
                    // that interface just went away; the list is rebuilt next time
                }
            }
            val now = System.currentTimeMillis()
            if (peers.values.removeAll { now - it.seen > FORGET }) onPeers()
            try { Thread.sleep(if (fast) 2000 else 6000) } catch (e: InterruptedException) { return }
        }
    }

    private fun broadcasts(): List<InetSocketAddress> =
        NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
            .flatMap { it.interfaceAddresses }.mapNotNull { it.broadcast }.distinct().map { InetSocketAddress(it, port) }

    companion object {
        const val PORT = 45454
        private const val MAX_FRAME = 4 * 1024 * 1024
        private const val FORGET = 25_000L
        private val MAGIC = "BZ1".toByteArray()
        private val COLOR = Regex("^#[0-9a-fA-F]{6}$")
        fun color(s: String) = if (COLOR.matches(s)) s else "#5b3df5"
    }
}
