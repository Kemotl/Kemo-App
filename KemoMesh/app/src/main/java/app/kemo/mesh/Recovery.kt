package app.kemo.mesh

import java.security.MessageDigest

/** The account key as text that can be written down, with a short check so a typing mistake is noticed. */
object Recovery {
    private fun check(k: ByteArray) = Crypto.hex(MessageDigest.getInstance("SHA-256").digest(k)).take(4)

    fun code(priv: ByteArray): String = (Crypto.hex(priv) + check(priv)).chunked(4).joinToString("-")

    fun key(code: String): ByteArray? {
        val s = code.lowercase().filter { !it.isWhitespace() && it != '-' }
        if (!Regex("[0-9a-f]{68}").matches(s)) return null
        val k = Crypto.unhex(s.take(64))
        return k.takeIf { check(it) == s.drop(64) }
    }
}
