package app.kemo.mesh

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * Carries a call through the chat server when the two phones cannot reach each other directly.
 *
 * The call engine (WebRTC) is told that the other phone lives at an address on this phone: this socket. Everything it sends
 * here travels over the normal encrypted chat connection and comes out of the same socket on the other phone. WebRTC still
 * prefers a direct path whenever one works.
 */
class Tunnel(val host: InetAddress, private val wait: Int = 20, private val out: (ByteArray) -> Unit) {
    private val socket = DatagramSocket(0, host)
    val port: Int get() = socket.localPort
    private val callers = ConcurrentHashMap<InetSocketAddress, Long>() // the call engine's own sockets
    @Volatile private var open = true

    init {
        socket.soTimeout = wait // before the thread starts: the tunnel may be closed at once
        thread(name = "call-tunnel", isDaemon = true) {
            val p = DatagramPacket(ByteArray(2048), 2048)
            val batch = ByteBuffer.allocate(MAX)
            var since = 0L
            while (open) {
                try {
                    p.length = 2048
                    socket.receive(p)
                    if (p.address != host) continue // only this phone's own call may use the tunnel
                    callers[InetSocketAddress(p.address, p.port)] = System.currentTimeMillis()
                    if (batch.remaining() < p.length + 2) flush(batch)
                    if (batch.position() == 0) since = System.currentTimeMillis()
                    batch.putShort(p.length.toShort()).put(p.data, 0, p.length)
                } catch (e: java.net.SocketTimeoutException) {
                    // nothing new; send what is waiting
                } catch (e: java.io.IOException) {
                    if (open) throw e else break
                }
                if (batch.position() > 0 && System.currentTimeMillis() - since >= wait) flush(batch)
            }
        }
    }

    private fun flush(b: ByteBuffer) {
        if (b.position() == 0) return
        out(b.array().copyOf(b.position()))
        b.clear()
    }

    /** Packets from the other phone. Copies for sockets that did not ask are ignored by WebRTC. */
    fun arrive(batch: ByteArray) {
        val b = ByteBuffer.wrap(batch)
        val now = System.currentTimeMillis()
        val to = callers.filterValues { now - it < 10_000 }.keys
        while (b.remaining() >= 2) {
            val n = b.short.toInt() and 0xffff
            if (n > b.remaining()) return
            for (a in to) try { socket.send(DatagramPacket(batch, b.position(), n, a)) } catch (e: java.io.IOException) { if (!open) return }
            b.position(b.position() + n)
        }
    }

    fun close() { open = false; socket.close() }

    private companion object {
        const val MAX = 60_000
    }
}
