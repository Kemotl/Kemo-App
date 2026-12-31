package app.kemo.mesh

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log

/** Ringtones and message sounds. "default" is the phone's own sound; the others are in res/raw. */
class Sounds(private val ctx: Context) {
    private val prefs = ctx.getSharedPreferences("sounds", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null
    val ringing: Boolean get() = player?.let { runCatching { it.isPlaying && it.isLooping }.getOrDefault(false) } ?: false
    private val vibrator = if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(VibratorManager::class.java).defaultVibrator else @Suppress("DEPRECATION") ctx.getSystemService(Vibrator::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)

    var ring: String
        get() = prefs.getString("ring", "ring_ripple")!!
        set(v) { require(v in RINGS); prefs.edit().putString("ring", v).apply() }
    var note: String
        get() = prefs.getString("note", "note_drop")!!
        set(v) { require(v in NOTES); prefs.edit().putString("note", v).apply() }

    fun uri(name: String): Uri? = when (name) {
        "silent" -> null
        "default" -> null
        else -> Uri.parse("android.resource://${ctx.packageName}/raw/$name")
    }

    fun noteUri(): Uri? = if (note == "default") RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) else uri(note)
    private fun ringUri(): Uri? = if (ring == "default") RingtoneManager.getActualDefaultRingtoneUri(ctx, RingtoneManager.TYPE_RINGTONE) else uri(ring)

    /** Rings until stopped, and follows the phone's silent and vibrate modes. */
    fun startRinging() = main.post {
        if (player != null) return@post
        if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) ringUri()?.let { play(it, AudioAttributes.USAGE_NOTIFICATION_RINGTONE, true) }
        if (audio.ringerMode != AudioManager.RINGER_MODE_SILENT) vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 700, 900), 0))
        main.removeCallbacks(tooLong)
        main.postDelayed(tooLong, 50_000)
    }

    private val tooLong = Runnable { stop() }
    fun stop() { main.post { main.removeCallbacks(tooLong); player?.release(); player = null; vibrator.cancel() } }

    /** A message arrived while the app is open but another chat is on screen. */
    fun tone() = main.post { if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) noteUri()?.let { play(it, AudioAttributes.USAGE_NOTIFICATION, false) } }

    fun preview(kind: String, name: String) = main.post {
        player?.release()
        player = null
        val u = if (name == "default") RingtoneManager.getDefaultUri(if (kind == "ring") RingtoneManager.TYPE_RINGTONE else RingtoneManager.TYPE_NOTIFICATION) else uri(name)
        if (u != null) play(u, AudioAttributes.USAGE_MEDIA, false)
    }

    private fun play(u: Uri, usage: Int, loop: Boolean) {
        try {
            player?.release()
            player = MediaPlayer().apply {
                setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                setDataSource(ctx, u)
                isLooping = loop
                setOnCompletionListener { it.release(); if (player === it) player = null }
                prepare()
                start()
            }
        } catch (e: Exception) { // the phone's own ringtone can point to a file that was deleted
            Log.w("buzz", "could not play $u", e)
            player = null
        }
    }

    companion object {
        val RINGS = listOf("ring_ripple", "ring_cairo", "ring_lofi", "ring_space", "ring_rush", "ring_harp", "ring_marimba", "ring_oud", "ring_arcade", "ring_bells", "default", "silent")
        val NOTES = listOf("note_drop", "note_spark", "note_bubble", "note_knock", "note_coin", "note_soft", "note_glass", "note_pop", "note_chime", "note_oud", "default", "silent")
    }
}
