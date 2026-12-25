package app.kemo.mesh

import android.Manifest
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat

class Notifier(private val ctx: Context) : Engine.Alerts {
    private val nm = NotificationManagerCompat.from(ctx)

    init {
        fun channel(id: String, importance: Int, name: String, f: NotificationChannelCompat.Builder.() -> Unit = {}) =
            nm.createNotificationChannel(NotificationChannelCompat.Builder(id, importance).setName(name).apply(f).build())
        channel(MESSAGES, NotificationManagerCompat.IMPORTANCE_HIGH, "Messages")
        channel(REQUESTS, NotificationManagerCompat.IMPORTANCE_DEFAULT, "Friend requests")
        channel(CALLS, NotificationManagerCompat.IMPORTANCE_HIGH, "Calls") {
            setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), Notification.AUDIO_ATTRIBUTES_DEFAULT)
            setVibrationEnabled(true)
            setVibrationPattern(longArrayOf(0, 500, 400, 500, 400, 500))
        }
        channel(BACKGROUND, NotificationManagerCompat.IMPORTANCE_MIN, "Background connection")
    }

    private fun allowed() = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun open(chat: String?, call: Boolean = false, accept: Boolean = false): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            .setAction("open:$chat:$call:$accept").putExtra("chat", chat).putExtra("accept", accept)
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun act(what: String, chat: String, mutable: Boolean = false): PendingIntent {
        val i = Intent(ctx, NotificationAction::class.java).setAction(what).putExtra("chat", chat)
        val f = if (mutable && Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else if (mutable) 0 else PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(ctx, (what + chat).hashCode(), i, f or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun face(c: Contact): Bitmap = Bitmap.createBitmap(128, 128, Bitmap.Config.ARGB_8888).also {
        val g = Canvas(it)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = Color.parseColor(c.color)
        g.drawCircle(64f, 64f, 64f, p)
        p.color = Color.WHITE
        p.textSize = 62f
        p.typeface = Typeface.DEFAULT_BOLD
        p.textAlign = Paint.Align.CENTER
        g.drawText(c.name.take(1).uppercase(), 64f, 86f, p)
    }

    private fun person(c: Contact) = Person.Builder().setName(c.name).setKey(c.id).setIcon(IconCompat.createWithBitmap(face(c))).build()

    private fun line(m: Msg) = when {
        m.kind == "voice" -> "Voice message"
        m.kind == "photo" -> if (m.mime.startsWith("video/")) "Video" else "Photo"
        m.kind == "file" -> m.name
        else -> m.text
    }

    @Suppress("MissingPermission") // checked in allowed()
    private fun show(tag: String, id: Int, n: Notification) { if (allowed()) nm.notify(tag, id, n) }

    override fun message(c: Contact, unread: List<Msg>) {
        val news = unread.filter { it.kind != "note" }
        if (news.isEmpty()) return
        val style = NotificationCompat.MessagingStyle(Person.Builder().setName("You").build())
        news.takeLast(8).forEach { style.addMessage(line(it), it.at, person(c)) }
        val reply = NotificationCompat.Action.Builder(R.drawable.ic_notify, "Reply", act("reply", c.id, mutable = true))
            .addRemoteInput(RemoteInput.Builder("text").setLabel("Message").build())
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build()
        val read = NotificationCompat.Action.Builder(R.drawable.ic_notify, "Mark as read", act("read", c.id))
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build()
        val hidden = base(MESSAGES).setContentTitle("Buzz").setContentText("New message").build()
        show(c.id, MESSAGE, base(MESSAGES).setStyle(style).setLargeIcon(face(c)).setNumber(news.size).setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(hidden).setContentIntent(open(c.id)).setAutoCancel(true).addAction(reply).addAction(read).build())
    }

    override fun clear(chat: String) = nm.cancel(chat, MESSAGE)

    override fun request(name: String) =
        show("request", REQUEST, base(REQUESTS).setContentTitle("New friend request").setContentText("$name wants to be friends").setContentIntent(open(null)).setAutoCancel(true).build())

    override fun ring(c: Contact, video: Boolean) = show("call", CALL, base(CALLS)
        .setStyle(NotificationCompat.CallStyle.forIncomingCall(person(c), act("decline", c.id), open(c.id, call = true, accept = true)).setIsVideo(video))
        .setContentText(if (video) "Video call" else "Voice call").setCategory(NotificationCompat.CATEGORY_CALL).setOngoing(true).setOnlyAlertOnce(true)
        .setFullScreenIntent(open(c.id, call = true), true).setContentIntent(open(c.id, call = true)).setTimeoutAfter(45_000).build())

    override fun stopRinging() = nm.cancel("call", CALL)

    fun running(): Notification = base(BACKGROUND).setContentTitle("Buzz is connected").setContentText("Ready to receive messages").setOngoing(true).setContentIntent(open(null)).build()

    private fun base(channel: String) = NotificationCompat.Builder(ctx, channel).setSmallIcon(R.drawable.ic_notify).setColor(0xFF5B3DF5.toInt())

    companion object {
        const val SERVICE = 1
        private const val MESSAGE = 2
        private const val REQUEST = 3
        private const val CALL = 4
        private const val MESSAGES = "messages"
        private const val REQUESTS = "requests"
        private const val CALLS = "calls"
        private const val BACKGROUND = "background"
    }
}
