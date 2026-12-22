package app.kemo.mesh

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Small atomic file store for chats, contacts, etc. (JSON text). */
class Store(ctx: Context) {
    private val dir: File = ctx.filesDir

    @Synchronized
    fun read(name: String): String? = try {
        val f = File(dir, name)
        if (f.exists()) f.readText() else null
    } catch (e: Exception) {
        null
    }

    @Synchronized
    fun write(name: String, text: String) {
        try {
            val tmp = File(dir, "$name.tmp")
            tmp.writeText(text)
            tmp.renameTo(File(dir, name))
        } catch (e: Exception) {
            // best effort
        }
    }
}

/**
 * Keeps the private identity key encrypted with a key that lives in the Android Keystore
 * (so a copy of the app's files is not enough to read it). Falls back to plain storage
 * only on phones whose Keystore is broken.
 */
object IdentityStore {
    private const val ALIAS = "kemo_identity_wrap"

    fun load(ctx: Context): Crypto.KeyPair {
        val prefs = ctx.getSharedPreferences("identity", Context.MODE_PRIVATE)
        val enc = prefs.getString("priv_enc", null)
        val plain = prefs.getString("priv_plain", null)
        if (enc != null) {
            try {
                return Crypto.fromPrivate(unwrap(enc))
            } catch (e: Exception) {
                // keystore key lost: fall through and make a new identity
            }
        } else if (plain != null) {
            try {
                return Crypto.fromPrivate(Base64.decode(plain, Base64.NO_WRAP))
            } catch (e: Exception) {
                // fall through
            }
        }
        val kp = Crypto.generateKeyPair()
        val editor = prefs.edit().remove("priv_enc").remove("priv_plain")
        try {
            editor.putString("priv_enc", wrap(kp.priv))
        } catch (e: Exception) {
            editor.putString("priv_plain", Base64.encodeToString(kp.priv, Base64.NO_WRAP))
        }
        editor.apply()
        return kp
    }

    private fun secretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore")
        ks.load(null)
        val existing = ks.getKey(ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        kg.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return kg.generateKey()
    }

    private fun wrap(raw: ByteArray): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, secretKey())
        val ct = c.doFinal(raw)
        return Base64.encodeToString(c.iv + ct, Base64.NO_WRAP)
    }

    private fun unwrap(s: String): ByteArray {
        val all = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(128, all, 0, 12))
        return c.doFinal(all, 12, all.size - 12)
    }
}
