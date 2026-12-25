package app.kemo.mesh

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class LockedOut(cause: Throwable) : Exception("The phone could not unlock the saved keys", cause)

/**
 * The private key and the database key, wrapped by a key that never leaves the Android Keystore.
 * If unwrapping fails this throws. It never makes a new identity, because that would silently lose the account.
 */
class Secrets(ctx: Context, name: String) {
    private val prefs = ctx.getSharedPreferences("secrets_$name", Context.MODE_PRIVATE)

    val identity: Crypto.KeyPair by lazy { Crypto.fromPrivate(secret("identity") { Crypto.generateKeyPair().priv }) }

    /** Signing in brings the account's own key; signing out leaves a fresh one. Both need a new Engine afterwards. */
    fun become(priv: ByteArray) = check(prefs.edit().putString("identity", wrap(priv)).commit()) { "could not save the key" }
    val database: ByteArray by lazy { secret("database") { ByteArray(32).also { SecureRandom().nextBytes(it) } } }

    private fun secret(name: String, make: () -> ByteArray): ByteArray {
        val saved = prefs.getString(name, null)
        if (saved != null) return try { unwrap(saved) } catch (e: Exception) { throw LockedOut(e) }
        val fresh = make()
        check(prefs.edit().putString(name, wrap(fresh)).commit()) { "could not save $name" }
        return fresh
    }

    private fun wrapper(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build()
            )
            generateKey()
        }
    }

    private fun wrap(raw: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, wrapper()) }
        return Base64.encodeToString(c.iv + c.doFinal(raw), Base64.NO_WRAP)
    }

    private fun unwrap(s: String): ByteArray {
        val all = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, wrapper(), GCMParameterSpec(128, all, 0, 12)) }
        return c.doFinal(all, 12, all.size - 12)
    }

    private companion object { const val ALIAS = "kemo_identity_wrap" }
}
