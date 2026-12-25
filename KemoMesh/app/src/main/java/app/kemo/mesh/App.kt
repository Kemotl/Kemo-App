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
import android.os.IBinder
import android.util.Log
import androidx.core.app.RemoteInput
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.UUID

class App : Application() {
    lateinit var alerts: Notifier; private set
    var engine: Engine? = null; private set
    var problem: String? = null; private set // shown instead of the app; nothing is deleted

    override fun onCreate() {
        super.onCreate()
        alerts = Notifier(this)
        try {
            engine = Engine(this, alerts = alerts).also { it.start() }
        } catch (e: LockedOut) {
            Log.e("buzz", "keys are locked", e)
            problem = "This phone could not unlock your saved chats. Restart the phone and open Buzz again."
            return
        }
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { engine?.networkChanged() }
        })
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
            "decline" -> { e.command(obj("c" to "signal", "chat" to chat, "s" to obj("k" to "hang", "why" to "Call declined"))) {}; App.of(c).alerts.stopRinging() }
        }
    }
}
