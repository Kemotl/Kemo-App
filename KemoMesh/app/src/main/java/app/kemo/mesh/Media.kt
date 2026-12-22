package app.kemo.mesh

import android.content.ContentValues
import android.content.Context
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import java.io.File
import java.util.UUID

object Media {
    /** Files travel in pieces of this size, so there is no limit on the total size. */
    const val CHUNK = 256 * 1024

    fun mediaDir(ctx: Context): File = File(ctx.filesDir, "media").also { it.mkdirs() }

    /** Copies a picked file into app storage. Returns the copy and its display name. */
    fun importUri(ctx: Context, uri: Uri): Pair<File, String>? {
        var name = "file"
        try {
            ctx.contentResolver.query(uri, null, null, null, null)?.use { c ->
                val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (i >= 0 && c.moveToFirst()) name = c.getString(i) ?: name
            }
        } catch (e: Exception) {
            // keep the default name
        }
        val out = File(mediaDir(ctx), UUID.randomUUID().toString() + "_" + name.replace('/', '_'))
        try {
            val input = ctx.contentResolver.openInputStream(uri) ?: return null
            input.use { i -> out.outputStream().use { o -> i.copyTo(o) } }
        } catch (e: Exception) {
            return null
        }
        return Pair(out, name)
    }

    fun saveToDownloads(ctx: Context, src: File, displayName: String): Boolean {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                val values = ContentValues()
                values.put(MediaStore.Downloads.DISPLAY_NAME, displayName)
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/KemoMesh")
                val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return false
                val os = ctx.contentResolver.openOutputStream(uri) ?: return false
                os.use { o -> src.inputStream().use { i -> i.copyTo(o) } }
                return true
            } else {
                val dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: return false
                src.copyTo(File(dir, displayName), overwrite = true)
                return true
            }
        } catch (e: Exception) {
            return false
        }
    }

    fun sizeText(b: Long): String = when {
        b < 1024L -> "$b B"
        b < 1024L * 1024 -> "${b / 1024} KB"
        b < 1024L * 1024 * 1024 -> String.format(java.util.Locale.US, "%.1f MB", b / 1048576.0)
        else -> String.format(java.util.Locale.US, "%.2f GB", b / 1073741824.0)
    }
}

class VoiceRecorder(private val ctx: Context) {
    private var rec: MediaRecorder? = null
    private var file: File? = null
    private var startedAt = 0L

    fun start(): Boolean {
        var r: MediaRecorder? = null
        try {
            val f = File(Media.mediaDir(ctx), "voice_" + System.currentTimeMillis() + ".m4a")
            r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(ctx) else MediaRecorder()
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioEncodingBitRate(64000)
            r.setAudioSamplingRate(44100)
            r.setOutputFile(f.absolutePath)
            r.prepare()
            r.start()
            rec = r
            file = f
            startedAt = System.currentTimeMillis()
            return true
        } catch (e: Exception) {
            runCatching { r?.release() }
            rec = null
            return false
        }
    }

    /** Returns the recorded file, or null if it was too short or failed. */
    fun stop(): File? {
        val r = rec ?: return null
        rec = null
        val f = file
        try {
            r.stop()
            r.release()
        } catch (e: Exception) {
            runCatching { r.release() }
            f?.delete()
            return null
        }
        if (System.currentTimeMillis() - startedAt < 600) {
            f?.delete()
            return null
        }
        return f
    }
}
