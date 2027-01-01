package app.kemo.mesh

import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

/** Turns what "Share" in Spotify or Anghami gives into one clean song link with its name. The music itself always plays from its own service. */
object Songs {
    private val http = OkHttpClient.Builder().callTimeout(12, TimeUnit.SECONDS).build()
    private val LINK = Regex("https://(?:open\\.spotify\\.com|spotify\\.link|play\\.anghami\\.com|open\\.anghami\\.com|angha\\.me)/\\S+")
    private val SPOTIFY = Regex("https://open\\.spotify\\.com/(?:intl-[a-z-]+/)?track/([A-Za-z0-9]{10,30})")
    private val ANGHAMI = Regex("https://(?:play|open)\\.anghami\\.com/song/([0-9]{1,15})")

    val PIECE = Regex("https://audio-ssl\\.itunes\\.apple\\.com/itunes-assets/[A-Za-z0-9/_.-]{10,220}\\.m4a")
    private val ART = Regex("https://[a-z0-9-]{1,20}\\.mzstatic\\.com/[A-Za-z0-9/_.%-]{10,300}")

    /** Where a music app is, and the page that looks for [words] in it. */
    fun app(name: String, words: String): Pair<String, String>? {
        val (pack, site) = when (name) { "spotify" -> "com.spotify.music" to "https://open.spotify.com/"; "anghami" -> "com.anghami" to "https://play.anghami.com/"; else -> return null }
        return pack to if (words.isBlank()) site else site.toHttpUrl().newBuilder().addPathSegment("search").addPathSegment(words.trim().take(80)).build().toString()
    }

    /** Whether a copied text has a song link in it. */
    fun link(text: String) = LINK.containsMatchIn(text)

    /** The song a link points to, without the tracking parts, or null when it is not a song. */
    fun clean(url: String): String? = SPOTIFY.find(url)?.let { "https://open.spotify.com/track/" + it.groupValues[1] } ?: ANGHAMI.find(url)?.let { "https://play.anghami.com/song/" + it.groupValues[1] }

    /** Songs by name, or the most played ones in [country] when [words] is empty. Each has its name, its cover and a 30 second piece that Apple Music offers for listening. */
    fun search(words: String, country: String): JSONObject {
        val q = words.trim().take(80)
        val land = country.lowercase().takeIf { Regex("[a-z]{2}").matches(it) } ?: "eg"
        val url = if (q.isNotEmpty()) "https://itunes.apple.com/search".toHttpUrl().newBuilder().addQueryParameter("term", q).addQueryParameter("media", "music").addQueryParameter("entity", "song").addQueryParameter("limit", "40").addQueryParameter("country", land).build()
        else {
            val top = JSONObject(get("https://rss.applemarketingtools.com/api/v2/$land/music/most-played/25/songs.json".toHttpUrl())).getJSONObject("feed").getJSONArray("results")
            val ids = (0 until top.length()).map { top.getJSONObject(it).getString("id") }.filter { it.all(Char::isDigit) }
            "https://itunes.apple.com/lookup".toHttpUrl().newBuilder().addQueryParameter("id", ids.joinToString(",")).addQueryParameter("country", land).build()
        }
        return obj("ok" to true, "list" to list(JSONObject(get(url))))
    }

    private fun get(url: okhttp3.HttpUrl) = http.newCall(Request.Builder().url(url).build()).execute().use { if (it.isSuccessful) it.body!!.string() else throw java.io.IOException("music search ${it.code}") }

    /** Only songs that can be heard, each once, with nothing but addresses of Apple's own music servers. */
    fun list(found: JSONObject): JSONArray {
        val out = JSONArray(); val seen = HashSet<String>(); val all = found.optJSONArray("results") ?: return out
        for (i in 0 until all.length()) {
            val s = all.optJSONObject(i) ?: continue
            val name = s.optString("trackName").trim(); val by = s.optString("artistName").trim(); val piece = s.optString("previewUrl")
            if (name.isEmpty() || !PIECE.matches(piece) || !seen.add("$name|$by".lowercase())) continue
            out.put(obj("song" to piece, "name" to name.take(80), "by" to by.take(80), "art" to s.optString("artworkUrl100").takeIf { ART.matches(it) }))
        }
        return out
    }

    fun find(text: String): JSONObject {
        val link = LINK.find(text)?.value ?: return obj("ok" to false, "error" to "Paste a song link from Spotify or Anghami")
        // short links only say where to go after they are opened
        val song = clean(link) ?: http.newCall(Request.Builder().url(link).build()).execute().use { clean(it.request.url.toString()) ?: clean(it.peekBody(200_000).string()) }
            ?: return obj("ok" to false, "error" to "That link is not one song")
        val title = if (!song.contains("spotify")) text.substringBefore("http").trim().take(80)
        else http.newCall(Request.Builder().url("https://open.spotify.com/oembed".toHttpUrl().newBuilder().addQueryParameter("url", song).build()).build()).execute().use { r -> if (r.isSuccessful) JSONObject(r.body!!.string()).optString("title") else "" }
        return obj("ok" to true, "song" to song, "title" to title.ifBlank { "A song" })
    }
}
