package app.kemo.mesh

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

/** Keeps the app process alive so messages arrive while the screen is off or the app is closed. */
class MeshService : Service() {

    override fun onCreate() {
        super.onCreate()
        val n = Notifier.serviceNotification(this)
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(Notifier.SERVICE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(Notifier.SERVICE_ID, n)
            }
        } catch (e: Exception) {
            stopSelf()
            return
        }
        MeshEngine.get(this)       // make sure the engine (and its connections) is running
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        fun start(ctx: Context) {
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, MeshService::class.java))
            } catch (e: Exception) {
                // the system may refuse when the app is restricted; the app still works while open
            }
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) MeshService.start(context)
    }
}
