package app.kemo.mesh

import org.json.JSONArray
import org.json.JSONObject

/** A group lives only on its members' phones. Each message is encrypted and sent to every member on its own. */
data class Member(val pub: String, val user: String, val name: String, val color: String, val since: Long)

data class Group(val id: String, val name: String, val color: String, val v: Long, val admins: List<String>, val members: List<Member>,
    val desc: String = "", val only: Boolean = false, val pic: String = "") {
    fun has(pub: String) = members.any { it.pub == pub }

    fun json(): JSONObject = obj("g" to id, "name" to name, "desc" to desc, "only" to only, "pic" to pic, "color" to color, "v" to v, "admins" to JSONArray(admins),
        "members" to JSONArray(members.map { obj("pub" to it.pub, "user" to it.user, "name" to it.name, "color" to it.color, "since" to it.since) }))

    /** Without this member. A group is never left without an admin: every phone picks the same one. */
    fun without(pub: String): Group {
        val rest = members.filter { it.pub != pub }
        return copy(members = rest, admins = (admins - pub).ifEmpty { listOfNotNull(rest.firstOrNull()?.pub) })
    }

    companion object {
        const val MAX = 30
        const val PIC = 40_000
        private val ID = Regex("g[0-9a-f]{32}")

        /** Returns null for anything that is not a sensible group. */
        fun read(j: JSONObject): Group? {
            val id = j.optString("g")
            val list = j.optJSONArray("members") ?: return null
            val admins = j.optJSONArray("admins") ?: return null
            if (!ID.matches(id) || list.length() !in 1..MAX) return null
            val members = (0 until list.length()).map { list.getJSONObject(it) }.map {
                Member(it.getString("pub").take(60), it.getString("user").take(20), it.getString("name").take(30), Lan.color(it.optString("color")), it.optLong("since"))
            }
            return Group(id, j.optString("name").take(30).ifBlank { "Group" }, Lan.color(j.optString("color")), j.optLong("v"), (0 until admins.length()).map { admins.getString(it) }, members,
                j.optString("desc").take(200), j.optBoolean("only"), j.optString("pic").takeIf { it.length <= PIC }.orEmpty())
        }
    }
}
