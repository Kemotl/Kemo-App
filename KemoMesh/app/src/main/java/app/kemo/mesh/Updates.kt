package app.kemo.mesh

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/**
 * New versions come from the project's GitHub releases: tag "v<versionCode>" with one .apk attached.
 * Android itself refuses an APK that is not signed with the same key as this app.
 */
class Updates(private val ctx: Context) {
    private val http = OkHttpClient.Builder().callTimeout(10, TimeUnit.MINUTES).build()

    class Release(val code: Int, val notes: String, val url: String, val size: Long)

    fun newest(): Release? = http.newCall(Request.Builder().url(Config.RELEASES).header("Accept", "application/vnd.github+json").build()).execute().use { r ->
        if (r.code == 404) return null // nothing published yet
        if (!r.isSuccessful) throw java.io.IOException("GitHub answered ${r.code}")
        parse(r.body!!.string(), BuildConfig.VERSION_CODE)
    }

    fun download(rel: Release, progress: (Int) -> Unit): Intent {
        val f = File(File(ctx.cacheDir, "shared").apply { mkdirs() }, "Buzz-${rel.code}.apk")
        http.newCall(Request.Builder().url(rel.url).build()).execute().use { r ->
            if (!r.isSuccessful) throw java.io.IOException("GitHub answered ${r.code}")
            r.body!!.byteStream().use { i ->
                f.outputStream().use { o ->
                    val b = ByteArray(64 * 1024)
                    var done = 0L
                    var shown = -1
                    while (true) {
                        val n = i.read(b)
                        if (n < 0) break
                        o.write(b, 0, n)
                        done += n
                        val p = (done * 100 / rel.size.coerceAtLeast(1)).toInt()
                        if (p != shown) { shown = p; progress(p) }
                    }
                }
            }
        }
        return Intent(Intent.ACTION_VIEW).setDataAndType(FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f), "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    companion object {
        fun parse(json: String, mine: Int): Release? {
            val j = JSONObject(json)
            val code = j.getString("tag_name").removePrefix("v").toIntOrNull() ?: return null
            if (code <= mine) return null
            val a = j.getJSONArray("assets")
            val apk = (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.getString("name").endsWith(".apk") } ?: return null
            return Release(code, j.optString("body"), apk.getString("browser_download_url"), apk.getLong("size"))
        }
    }
}
