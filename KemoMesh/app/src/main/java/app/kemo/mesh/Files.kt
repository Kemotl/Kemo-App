package app.kemo.mesh

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

class Picked(val token: String, val file: File, val name: String, val mime: String)

/** Photos, files and voice notes. Files on disk are named by id, never by a name another person chose. */
class Files(private val ctx: Context, space: String) {
    private val dir = File(ctx.filesDir, "media_$space").apply { mkdirs() }
    private val shared = File(ctx.cacheDir, "shared").apply { mkdirs() }

    fun of(id: String): File { require(validId(id)); return File(dir, id) }
    fun thumb(id: String): File { require(validId(id)); return File(dir, "$id.t") }
    fun delete(id: String) { of(id).delete(); thumb(id).delete() }
    fun wipe() { dir.listFiles()?.forEach { it.delete() } }

    /** Copies a picked item into the app, so it can still be sent if the original is moved. */
    fun import(uri: Uri): Picked {
        var name = "file"
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) name = it.getString(0) ?: name }
        val token = UUID.randomUUID().toString()
        ctx.contentResolver.openInputStream(uri)?.use { i -> of(token).outputStream().use { i.copyTo(it, 256 * 1024) } } ?: throw java.io.FileNotFoundException(name)
        return Picked(token, of(token), name, ctx.contentResolver.getType(uri) ?: "application/octet-stream")
    }

    fun videoPreview(f: File): ByteArray = android.media.MediaMetadataRetriever().run {
        try {
            setDataSource(f.path)
            val b = getFrameAtTime(0) ?: return Packet.NONE
            val k = 480f / maxOf(b.width, b.height, 480)
            ByteArrayOutputStream().also { Bitmap.createScaledBitmap(b, (b.width * k).toInt(), (b.height * k).toInt(), true).compress(Bitmap.CompressFormat.JPEG, 60, it) }.toByteArray()
        } catch (e: RuntimeException) {
            Packet.NONE // a format this phone cannot read; the video is still sent
        } finally { release() }
    }

    /** A small preview that travels with the message, so a photo is recognizable before it has fully arrived. */
    fun preview(f: File): ByteArray {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(f.path, o)
        if (o.outWidth <= 0) return Packet.NONE
        var n = 1
        while (maxOf(o.outWidth, o.outHeight) / (n * 2) >= 480) n *= 2
        val b = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = n }) ?: return Packet.NONE
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 55, it) }.toByteArray()
    }

    /** A square 320 pixel copy of a picture for the profile, turned the right way up and small enough for the server. */
    fun avatar(f: File): ByteArray? = try {
        val b = if (Build.VERSION.SDK_INT >= 28) android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(f)) { d, info, _ ->
            d.allocator = android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE
            d.setTargetSampleSize(maxOf(1, minOf(info.size.width, info.size.height) / 320))
        } else {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(f.path, o)
            BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = maxOf(1, minOf(o.outWidth, o.outHeight) / 320) })!!
        }
        val side = minOf(b.width, b.height)
        val small = Bitmap.createScaledBitmap(Bitmap.createBitmap(b, (b.width - side) / 2, (b.height - side) / 2, side, side), 320, 320, true)
        listOf(82, 68, 52, 36).firstNotNullOfOrNull { q -> ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray().takeIf { it.size <= 55 * 1024 } }
    } catch (e: Exception) {
        null // not a picture this phone can read
    }

    /** A copy of a picture small enough to sit behind a chat, turned the right way up. */
    /** What sits behind a chat: a picture (.jpg), or the name of a ready-made one (.txt). */
    fun wall(chat: String, ext: String) = File(File(ctx.filesDir, "wall").apply { mkdirs() }, "$chat.$ext")

    fun setWall(chat: String, preset: String, jpg: ByteArray) {
        require(validId(chat))
        if (jpg.isNotEmpty()) { wall(chat, "jpg").writeBytes(jpg); wall(chat, "txt").delete() }
        else { wall(chat, "jpg").delete(); wall(chat, "txt").writeText(preset) }
    }

    fun wallpaper(f: File): ByteArray? = try {
        val b = if (Build.VERSION.SDK_INT >= 28) android.graphics.ImageDecoder.decodeBitmap(android.graphics.ImageDecoder.createSource(f)) { d, info, _ ->
            d.allocator = android.graphics.ImageDecoder.ALLOCATOR_SOFTWARE
            d.setTargetSampleSize(maxOf(1, maxOf(info.size.width, info.size.height) / 1600))
        } else {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(f.path, o)
            BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = maxOf(1, maxOf(o.outWidth, o.outHeight) / 1600) })!!
        }
        // it also travels to the friend inside one message, so keep it small
        var pic = b
        var q = 92
        var out: ByteArray
        while (true) {
            out = ByteArrayOutputStream().also { pic.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray()
            if (out.size <= 180_000 || pic.width < 400) break
            // lower the quality a little first, then make the picture smaller: a smaller sharp picture looks better than a large blocky one
            if (q > 68) q -= 8 else pic = Bitmap.createScaledBitmap(pic, pic.width * 85 / 100, pic.height * 85 / 100, true)
        }
        out
    } catch (e: Exception) {
        null
    }

    private fun export(m: Msg): File {
        val safe = m.name.replace(Regex("[\\\\/:*?\"<>|\\p{Cc}]"), "_").trim('.', ' ').takeLast(100).ifEmpty { "file" }
        return File(shared, m.id).apply { mkdirs() }.let { File(it, safe) }.also { of(m.id).copyTo(it, overwrite = true) }
    }

    fun open(m: Msg): Intent {
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", export(m))
        return Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(uri, m.mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), m.name)
    }

    fun share(m: Msg): Intent {
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", export(m))
        return Intent.createChooser(Intent(Intent.ACTION_SEND).setType(m.mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null)
    }

    fun save(m: Msg) {
        if (Build.VERSION.SDK_INT < 29) throw UnsupportedOperationException("Open the file and save it from there")
        val v = ContentValues()
        v.put(MediaStore.Downloads.DISPLAY_NAME, m.name)
        v.put(MediaStore.Downloads.MIME_TYPE, m.mime)
        v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Buzz")
        val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw java.io.IOException("no place to save")
        ctx.contentResolver.openOutputStream(uri)!!.use { o -> of(m.id).inputStream().use { it.copyTo(o) } }
    }
}
