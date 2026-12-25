package app.kemo.mesh

import java.nio.ByteBuffer
import org.json.JSONObject

/** What gets encrypted: [JSON length][JSON][bytes]. */
class Packet(val json: JSONObject, val blob: ByteArray = NONE) {
    val type: String get() = json.optString("t")

    fun bytes(): ByteArray {
        val j = json.toString().toByteArray()
        return ByteBuffer.allocate(4 + j.size + blob.size).putInt(j.size).put(j).put(blob).array()
    }

    companion object {
        val NONE = ByteArray(0)

        fun read(b: ByteArray): Packet? = try {
            val buf = ByteBuffer.wrap(b)
            val n = buf.int
            if (n < 0 || n > buf.remaining()) null
            else {
                val j = ByteArray(n).also { buf.get(it) }
                Packet(JSONObject(String(j)), ByteArray(buf.remaining()).also { buf.get(it) })
            }
        } catch (e: Exception) {
            null // not something this app wrote
        }
    }
}

private val ID = Regex("^[\\w-]{1,64}$")
fun validId(s: String) = ID.matches(s)
fun obj(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) if (v != null) put(k, v) }
fun JSONObject.str(k: String): String? = if (has(k) && !isNull(k)) getString(k) else null
