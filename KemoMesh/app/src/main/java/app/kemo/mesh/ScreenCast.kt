package app.kemo.mesh

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.HandlerThread
import java.io.ByteArrayOutputStream

/**
 * The picture of this phone's screen during a call, after Android asked the person. The page fetches it frame by frame and
 * sends it to the friend like a camera picture, because a web page inside an app cannot record the screen by itself.
 */
class ScreenCast(private val from: Activity, allowed: Intent, private val onEnd: () -> Unit) {
    private val thread = HandlerThread("screen").apply { start() }
    private val hand = Handler(thread.looper)
    private val projection: MediaProjection = from.getSystemService(MediaProjectionManager::class.java).getMediaProjection(Activity.RESULT_OK, allowed)
    private val lock = Object()
    private var jpg = ByteArray(0)
    private var count = 0
    private var last = 0L
    private var waiting = false
    private var closed = false
    private val width: Int
    private val height: Int
    private val reader: ImageReader
    private val display: VirtualDisplay

    init {
        val m = android.util.DisplayMetrics()
        @Suppress("DEPRECATION") from.windowManager.defaultDisplay.getRealMetrics(m)
        val k = minOf(1f, LONGEST / maxOf(m.widthPixels, m.heightPixels).toFloat())
        width = (m.widthPixels * k).toInt() / 2 * 2
        height = (m.heightPixels * k).toInt() / 2 * 2
        projection.registerCallback(object : MediaProjection.Callback() { override fun onStop() = stop() }, hand)
        reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        reader.setOnImageAvailableListener({ soon() }, hand)
        display = projection.createVirtualDisplay("buzz", width, height, m.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.surface, null, hand)
    }

    /** At most one picture every [GAP] ms, and always the newest one. */
    private fun soon() {
        if (waiting) return
        waiting = true
        hand.postDelayed({ waiting = false; if (!closed) take() }, maxOf(0, last + GAP - System.currentTimeMillis()))
    }

    private fun take() {
        val image = reader.acquireLatestImage() ?: return
        last = System.currentTimeMillis()
        val p = image.planes[0]
        val wide = Bitmap.createBitmap(p.rowStride / p.pixelStride, height, Bitmap.Config.ARGB_8888)
        wide.copyPixelsFromBuffer(p.buffer)
        image.close()
        val out = ByteArrayOutputStream(120_000)
        (if (wide.width == width) wide else Bitmap.createBitmap(wide, 0, 0, width, height)).compress(Bitmap.CompressFormat.JPEG, 68, out)
        synchronized(lock) { jpg = out.toByteArray(); count++; lock.notifyAll() }
    }

    /** A picture newer than number [seen], or null when nothing changed for a moment. Blocking. */
    fun next(seen: Int): Pair<Int, ByteArray>? = synchronized(lock) {
        if (count <= seen && !closed) lock.wait(250)
        if (count > seen && !closed) count to jpg else null
    }

    fun stop() {
        synchronized(lock) { if (closed) return; closed = true; lock.notifyAll() }
        projection.stop()
        display.release()
        reader.close()
        thread.quitSafely()
        from.runOnUiThread(onEnd)
    }

    private companion object {
        const val LONGEST = 1080f
        const val GAP = 85L
    }
}
