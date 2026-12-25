package app.kemo.mesh

import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * What a password protects. The phone stretches it into one key and splits that in two: [auth] is shown to the server to
 * sign in, [seal] locks the account's private key. The server never gets the password or [seal], so it cannot open the vault.
 */
class PasswordKeys(email: String, password: String) {
    private val master = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        .generateSecret(PBEKeySpec(password.toCharArray(), ("buzz|" + email.trim().lowercase()).toByteArray(), 210_000, 256)).encoded
    val auth: String = Crypto.hex(Box.derive(master, "auth"))
    val seal: ByteArray = Box.derive(master, "vault")
}

/** AES-256-GCM: [12-byte nonce][ciphertext and tag]. */
object Box {
    fun random(n: Int) = ByteArray(n).also { SecureRandom().nextBytes(it) }
    fun derive(key: ByteArray, label: String): ByteArray = Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(label.toByteArray()) }

    fun close(key: ByteArray, plain: ByteArray): ByteArray {
        val iv = random(12)
        return iv + Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv)); doFinal(plain) }
    }

    /** Null when the key is wrong or the box was changed. */
    fun open(key: ByteArray, box: ByteArray): ByteArray? = try {
        Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, box, 0, 12)); doFinal(box, 12, box.size - 12) }
    } catch (e: java.security.GeneralSecurityException) { null } catch (e: IllegalArgumentException) { null }
}
