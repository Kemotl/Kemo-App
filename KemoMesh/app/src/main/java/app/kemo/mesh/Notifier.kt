package app.kemo.mesh

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

object Notifier {
    private const val CH_MSG = "messages"
    private const val CH_SVC = "service"
    const val SERVICE_ID = 1

    fun ensureChannels(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(NotificationChannel(CH_SVC, "الاتصال في الخلفية", NotificationManager.IMPORTANCE_MIN))
        nm.createNotificationChannel(NotificationChannel(CH_MSG, "الرسايل", NotificationManager.IMPORTANCE_HIGH))
    }

    private fun builder(ctx: Context, channel: String): Notification.Builder =
        if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, channel) else Notification.Builder(ctx)

    private fun openIntent(ctx: Context, peer: String?): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java)
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        if (peer != null) i.putExtra("peer", peer)
        return PendingIntent.getActivity(
            ctx, peer?.hashCode() ?: 0, i,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }

    fun serviceNotification(ctx: Context): Notification {
        ensureChannels(ctx)
        return builder(ctx, CH_SVC)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Kemo Mesh شغال")
            .setContentText("بيستقبل رسايلك في الخلفية")
            .setOngoing(true)
            .setContentIntent(openIntent(ctx, null))
            .build()
    }

    fun message(ctx: Context, peer: String, title: String, text: String) {
        try {
            if (Build.VERSION.SDK_INT >= 33 &&
                ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return
            ensureChannels(ctx)
            val n = builder(ctx, CH_MSG)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(openIntent(ctx, peer))
                .build()
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(peer.hashCode(), n)
        } catch (e: Exception) {
            // notifications are optional
        }
    }

    fun cancel(ctx: Context, peer: String) {
        try {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(peer.hashCode())
        } catch (e: Exception) {
            // ignore
        }
    }
}
