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
    private val LINK = Regex("https?://(?:open\\.spotify\\.com|spotify\\.link|spotify\\.app\\.link|(?:(?:play|open|www)\\.)?anghami\\.com|angha\\.me|anghami\\.app\\.link)/[^\\s\"<>]+")
    private val SPOTIFY = Regex("https://open\\.spotify\\.com/(?:intl-[a-z-]+/)?track/([A-Za-z0-9]{10,30})")
    private val ANGHAMI = Regex("(?:https?://(?:(?:play|open|www)\\.)?anghami\\.com/(?:[a-z]{2}/)?|anghami://)song/([0-9]{1,15})")

    val PIECE = Regex("https://audio-ssl\\.itunes\\.apple\\.com/itunes-assets/[A-Za-z0-9/_.-]{10,220}\\.m4a")
    private val ART = Regex("https://[a-z0-9-]{1,20}\\.mzstatic\\.com/[A-Za-z0-9/_.%-]{10,300}|https://i\\.scdn\\.co/image/[a-f0-9]{20,60}|https://artwork\\.anghcdn\\.co/webp/\\?id=[0-9]{1,15}&size=[0-9]{2,4}")
    /** A cover picture from one of the music services, and nothing else. */
    fun isArt(url: String) = ART.matches(url)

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

    /** What a song's own page says about it. */
    class Song(val name: String, val by: String, val secs: Int, val art: String?)

    fun read(page: String): Song? {
        fun tag(k: String) = Regex("<meta[^>]*(?:property|name)=\"$k\"[^>]*content=\"([^\"]*)\"").find(page)?.groupValues?.get(1)?.let { android.text.Html.fromHtml(it, 0).toString().trim() }.orEmpty()
        val name = tag("og:title").ifEmpty { return null }
        val long = Regex("\"duration\"\\s*:\\s*\"PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?\"").find(page)?.groupValues?.drop(1)?.map { it.toIntOrNull() ?: 0 }?.let { (h, m, s) -> h * 3600 + m * 60 + s }
        val art = listOf(tag("og:image"), Regex("\"image\"\\s*:\\s*\"(https://artwork[^\"]+)\"").find(page)?.groupValues?.get(1)?.replace("\\u0026", "&").orEmpty()).firstOrNull { isArt(it) }
        return Song(name.take(80), tag("og:description").substringBefore(" \u00b7 ").trim().take(80), tag("music:duration").toIntOrNull() ?: long ?: 0, art)
    }

    private fun plain(s: String) = java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFKD).replace(Regex("\\(.*?\\)|\\[.*?]|\\bfeat\\b.*|\\bft\\b.*"), "").filter { it.isLetterOrDigit() }
    private fun alike(a: String, b: String): Boolean { val x = plain(a); val y = plain(b); return x.length > 1 && y.length > 1 && (x == y || minOf(x.length, y.length) > 3 && (x in y || y in x)) }

    /** The same song among search results. Two of these must agree: its name, its singer, its length. Names may be written in other letters there. */
    fun same(song: Song, found: JSONObject): JSONObject? {
        val all = found.optJSONArray("results") ?: return null
        return (0 until all.length()).mapNotNull { all.optJSONObject(it) }.filter { PIECE.matches(it.optString("previewUrl")) }
            .map { r -> r to (if (alike(song.name, r.optString("trackName"))) 2 else 0) + (if (alike(song.by, r.optString("artistName"))) 2 else 0) + (if (song.secs > 0 && kotlin.math.abs(r.optLong("trackTimeMillis") / 1000 - song.secs) <= 3) 1 else 0) }
            .filter { it.second > 2 }.maxByOrNull { it.second }?.first
    }

    private fun visit(url: String, language: String) = http.newCall(Request.Builder().url(url).header("User-Agent", BROWSER).header("Accept-Language", language).build()).execute().use { it.request.url.toString() to it.peekBody(600_000).string() }

    /** The song in what Spotify or Anghami shared. When Apple Music has the same song, its 30 second piece is used, so it plays inside Buzz. */
    fun find(text: String, country: String): JSONObject {
        val link = LINK.find(text)?.value?.trimEnd('.', ',', ')')?.replace("http://", "https://") ?: return obj("ok" to false, "error" to "Paste a song link from Spotify or Anghami")
        // short links only say where to go after they are opened
        val song = clean(link) ?: visit(link, "en").let { (at, page) -> clean(at) ?: clean(java.net.URLDecoder.decode(at.replace("+", " "), "UTF-8")) ?: clean(page.replace("\\/", "/")) }
            ?: return obj("ok" to false, "error" to "That link is not one song")
        val about = try { read(visit(song, "en").second) } catch (e: java.io.IOException) { null }
        val piece = about?.let { a ->
            listOf(country.lowercase(), "us").filter { Regex("[a-z]{2}").matches(it) }.distinct().firstNotNullOfOrNull { land ->
                try { same(a, JSONObject(get("https://itunes.apple.com/search".toHttpUrl().newBuilder().addQueryParameter("term", "${a.name} ${a.by}".take(120)).addQueryParameter("media", "music").addQueryParameter("entity", "song").addQueryParameter("limit", "25").addQueryParameter("country", land).build()))) }
                catch (e: java.io.IOException) { null } catch (e: org.json.JSONException) { null }
            }
        }
        val title = about?.let { if (it.by.isEmpty()) it.name else "${it.name} - ${it.by}" } ?: text.substringBefore("http").trim()
        return obj("ok" to true, "song" to (piece?.getString("previewUrl") ?: song), "title" to title.take(80).ifBlank { "A song" }, "art" to (piece?.optString("artworkUrl100")?.takeIf { isArt(it) } ?: about?.art))
    }

    private const val BROWSER = "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36"
}
