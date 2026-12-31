package app.kemo.mesh

import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/** Turns what "Share" in Spotify or Anghami gives into one clean song link with its name. The music itself always plays from its own service. */
object Songs {
    private val http = OkHttpClient.Builder().callTimeout(12, TimeUnit.SECONDS).build()
    private val LINK = Regex("https://(?:open\\.spotify\\.com|spotify\\.link|play\\.anghami\\.com|open\\.anghami\\.com|angha\\.me)/\\S+")
    private val SPOTIFY = Regex("https://open\\.spotify\\.com/(?:intl-[a-z-]+/)?track/([A-Za-z0-9]{10,30})")
    private val ANGHAMI = Regex("https://(?:play|open)\\.anghami\\.com/song/([0-9]{1,15})")

    /** The song a link points to, without the tracking parts, or null when it is not a song. */
    fun clean(url: String): String? = SPOTIFY.find(url)?.let { "https://open.spotify.com/track/" + it.groupValues[1] } ?: ANGHAMI.find(url)?.let { "https://play.anghami.com/song/" + it.groupValues[1] }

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
