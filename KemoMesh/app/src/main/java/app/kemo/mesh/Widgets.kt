package app.kemo.mesh

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.RemoteViews
import java.text.DateFormat
import java.util.Date
import org.json.JSONObject

/** Home screen widgets: newest chats, what I sent and whether it was read, friends at one tap, and Buzz AI. */
sealed class BuzzWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, m: AppWidgetManager, ids: IntArray) = Widgets.refresh(c)
}
class ChatsWidget : BuzzWidget()
class SentWidget : BuzzWidget()
class FriendsWidget : BuzzWidget()
class AiWidget : BuzzWidget()

object Widgets {
    private val main = Handler(Looper.getMainLooper())
    private val kinds = mapOf("chats" to ChatsWidget::class.java, "sent" to SentWidget::class.java, "friends" to FriendsWidget::class.java, "ai" to AiWidget::class.java)
    private val rows = listOf(R.id.r1, R.id.r2, R.id.r3)
    private val names = listOf(R.id.n1, R.id.n2, R.id.n3)
    private val texts = listOf(R.id.t1, R.id.t2, R.id.t3)
    private val ends = listOf(R.id.e1, R.id.e2, R.id.e3)
    private val faces = listOf(R.id.f1, R.id.f2, R.id.f3, R.id.f4)
    private val calls = listOf(R.id.c1, R.id.c2, R.id.c3, R.id.c4)

    /** Several changes close together are drawn once. Nothing is read when no widget is on the home screen. */
    fun refresh(ctx: Context) {
        val c = ctx.applicationContext
        main.removeCallbacksAndMessages(null)
        main.postDelayed({
            val m = AppWidgetManager.getInstance(c)
            val here = kinds.mapValues { (_, k) -> m.getAppWidgetIds(ComponentName(c, k)) }.filterValues { it.isNotEmpty() }
            val e = App.of(c).engine
            if (here.isEmpty() || e == null) return@postDelayed
            e.loop.post {
                val g = e.glance()
                for ((kind, ids) in here) m.updateAppWidget(ids, view(c, kind, g))
            }
        }, 700)
    }

    fun view(c: Context, kind: String, g: JSONObject): RemoteViews = when (kind) {
        "ai" -> RemoteViews(c.packageName, R.layout.widget_ai).apply { setOnClickPendingIntent(R.id.box, open(c, null, "ai")) }
        "friends" -> RemoteViews(c.packageName, R.layout.widget_friends).apply {
            val l = g.getJSONArray("chats")
            for (i in faces.indices) {
                val x = l.optJSONObject(i)
                setViewVisibility(faces[i], if (x == null) View.INVISIBLE else View.VISIBLE)
                if (x == null) continue
                setTextViewText(calls[i], x.getString("name").take(1).uppercase())
                setInt(calls[i], "setTextColor", Color.WHITE)
                setInt(faces[i], "setBackgroundResource", if (x.getInt("unread") > 0) R.drawable.w_face_new else R.drawable.w_face)
                setContentDescription(faces[i], x.getString("name"))
                setOnClickPendingIntent(faces[i], open(c, x.getString("id"), null))
            }
            setViewVisibility(R.id.empty, if (l.length() == 0) View.VISIBLE else View.GONE)
        }
        else -> RemoteViews(c.packageName, R.layout.widget_list).apply {
            val sent = kind == "sent"
            val l = g.getJSONArray(if (sent) "sent" else "chats")
            val n = g.getInt("unread")
            setTextViewText(R.id.title, if (sent) "You sent" else if (n > 0) "$n new" else "Buzz")
            setOnClickPendingIntent(R.id.box, open(c, null, "chats"))
            for (i in rows.indices) {
                val x = l.optJSONObject(i)
                setViewVisibility(rows[i], if (x == null) View.GONE else View.VISIBLE)
                if (x == null) continue
                setTextViewText(names[i], (if (sent) "To " else "") + x.getString("name"))
                setTextViewText(texts[i], if (sent) x.getString("sent") else x.getString("text"))
                setTextViewText(ends[i], if (sent) state(x.getInt("st")) else if (x.getInt("unread") > 0) x.getInt("unread").toString() else DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(x.getLong("at"))))
                setOnClickPendingIntent(rows[i], open(c, x.getString("id"), null))
            }
            setViewVisibility(R.id.empty, if (l.length() == 0) View.VISIBLE else View.GONE)
        }
    }

    fun state(st: Int) = when (st) { Msg.READ -> "Read"; Msg.DELIVERED -> "Delivered"; Msg.SENT -> "Sent"; Msg.FAILED -> "Not sent"; else -> "Waiting" }

    private fun open(c: Context, chat: String?, tab: String?): PendingIntent {
        val i = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK).setAction("widget:$chat:$tab").putExtra("chat", chat).putExtra("tab", tab)
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Asks the phone to put a widget on the home screen. False when this phone wants it done by hand. */
    fun add(c: Context, kind: String): Boolean {
        val k = kinds[kind] ?: return false
        val m = AppWidgetManager.getInstance(c)
        return Build.VERSION.SDK_INT >= 26 && m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(ComponentName(c, k), null, null)
    }
}
