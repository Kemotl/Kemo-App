package app.kemo.mesh

import android.app.Application
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.IBinder
import android.util.Log
import androidx.core.app.RemoteInput
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.UUID

class App : Application() {
    lateinit var sounds: Sounds; private set
    lateinit var alerts: Notifier; private set
    var onNewEngine: (() -> Unit)? = null // the open screen, which must follow the new engine
    private val main = Handler(Looper.getMainLooper())
    var engine: Engine? = null; private set
    var problem: String? = null; private set // shown instead of the app; nothing is deleted

    val brain by lazy { Brain(this) }

    override fun onCreate() {
        super.onCreate()
        if (java.io.File("/proc/self/cmdline").readText().trim('\u0000', ' ') != packageName) return // the AI model's own process needs none of this, and two engines must never share the chats
        sounds = Sounds(this)
        alerts = Notifier(this, sounds)
        try {
            startEngine()
        } catch (e: LockedOut) {
            Log.e("buzz", "keys are locked", e)
            problem = "This phone could not unlock your saved chats. Restart the phone and open Buzz again."
            return
        }
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { engine?.networkChanged() }
        })
    }

    private fun startEngine() { engine = Engine(this, alerts = alerts, restart = { main.post { restart() } }).also { it.start() } }

    /** Signing in or out changes the phone's key, and everything hangs on that key. */
    private fun restart() {
        engine?.stop()
        startEngine()
        onNewEngine?.invoke()
    }

    companion object { fun of(c: Context) = c.applicationContext as App }
}

/** Keeps the app running so messages arrive while it is closed. */
class KeepAlive : Service() {
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, Notifier.SERVICE, App.of(this).alerts.running(), type)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        fun start(c: Context) {
            try {
                ContextCompat.startForegroundService(c, Intent(c, KeepAlive::class.java))
            } catch (e: IllegalStateException) {
                Log.w("buzz", "Android did not allow the background connection now", e) // it starts the next time the app is opened
            }
        }
    }
}

/** Android silences the microphone of an app that leaves the screen, unless a visible service says a call is running. */
class CallService : Service() {
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val chat = intent?.getStringExtra("chat")
        if (chat == null) { stopSelf(); return START_NOT_STICKY }
        var type = 0
        if (Build.VERSION.SDK_INT >= 30) {
            fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == android.content.pm.PackageManager.PERMISSION_GRANTED
            if (has(android.Manifest.permission.RECORD_AUDIO)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            if (intent.getBooleanExtra("video", false) && has(android.Manifest.permission.CAMERA)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        }
        if (Build.VERSION.SDK_INT >= 29 && intent.getBooleanExtra("screen", false)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        ServiceCompat.startForeground(this, Notifier.ONGOING, App.of(this).alerts.ongoing(chat, intent.getStringExtra("name") ?: ""), type)
        if (intent.getBooleanExtra("screen", false)) { onScreen?.invoke(); onScreen = null }
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        var onScreen: (() -> Unit)? = null // Android gives the screen only after this service says it is shown
        fun start(c: Context, chat: String, name: String, video: Boolean, screen: Boolean = false) =
            ContextCompat.startForegroundService(c, Intent(c, CallService::class.java).putExtra("chat", chat).putExtra("name", name).putExtra("video", video).putExtra("screen", screen))
        fun stop(c: Context) { c.stopService(Intent(c, CallService::class.java)) }
    }
}

class OnBoot : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == Intent.ACTION_BOOT_COMPLETED || i.action == Intent.ACTION_MY_PACKAGE_REPLACED) KeepAlive.start(c)
    }
}

/** Reply, Mark as read and Decline, used straight from a notification. */
class NotificationAction : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val e = App.of(c).engine ?: return
        val chat = i.getStringExtra("chat") ?: return
        when (i.action) {
            "reply" -> {
                val text = RemoteInput.getResultsFromIntent(i)?.getCharSequence("text")?.toString()?.trim()
                if (!text.isNullOrEmpty()) e.loop.post { e.read(chat); e.send(chat, UUID.randomUUID().toString(), text, null); e.refresh(chat) }
            }
            "read" -> e.loop.post { e.read(chat) }
            "hangup" -> e.loop.post { e.screen?.invoke(obj("t" to "hangup")) }
            "decline" -> { e.command(obj("c" to "signal", "chat" to chat, "s" to obj("k" to "hang", "why" to "Call declined"))) {}; App.of(c).alerts.stopRinging() }
        }
    }
}
