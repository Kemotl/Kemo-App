package app.kemo.mesh

import android.app.NotificationManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/** The real app on a virtual phone, chatting with a friend who runs a second engine. */
@RunWith(AndroidJUnit4::class)
class ScreenTest {
    private val ins = InstrumentationRegistry.getInstrumentation()
    private val ctx = ins.targetContext
    private lateinit var activity: MainActivity

    private fun js(s: String): String {
        val f = CompletableFuture<String>()
        ins.runOnMainSync { activity.web.evaluateJavascript(s) { f.complete(it) } }
        return f.get(25, TimeUnit.SECONDS) // right after it starts the virtual phone is busy with itself
    }

    private fun isTrue(s: String) = js("(()=>{try{return !!($s)}catch(e){return false}})()") == "true"
    private fun shell(c: String) = ins.uiAutomation.executeShellCommand(c).use { android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes() }

    /** The virtual phone's own home screen sometimes hangs, and its warning then lies over the app and takes every key. Stopping it takes the warning away. */
    private fun calmPhone() { shell("am force-stop com.google.android.apps.nexuslauncher"); Thread.sleep(500) }

    private fun shot(name: String) {
        Thread.sleep(700)
        val b = ins.uiAutomation.takeScreenshot() ?: return
        File(ctx.getExternalFilesDir("shots"), "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 90, it) }
    }

    private fun open(extra: Intent.() -> Unit = {}) {
        ctx.startActivity(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply(extra))
        until("the app to open", 40) {
            var a: MainActivity? = null
            ins.runOnMainSync { a = ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull() }
            a?.also { activity = it } != null
        }
    }

    private fun notes() = ctx.getSystemService(NotificationManager::class.java).activeNotifications.filter { it.id != Notifier.SERVICE }

    @Test fun wholeApp() {
        for (p in listOf("POST_NOTIFICATIONS", "RECORD_AUDIO", "CAMERA")) shell("pm grant ${ctx.packageName} android.permission.$p")
        val n = (100_000..999_999).random()
        calmPhone()
        open()
        until("the sign-in screen", 40) { isTrue("document.documentElement.classList.contains('native')&&here==='sign'") }
        js("set({motion:'low',move:false});learned=0;tune()") // the virtual phone draws without a graphics chip
        shot("01-sign-in")
        js("$('#le').value='bad';$('#lp').value='x';$('#nw').click()")
        until("a refusal") { isTrue("$('#lh').textContent.includes('email')") }
        js("$('#le').value='kemo_$n@example.com';$('#lp').value='long password';$('#nw').click()")
        js("$('#un').value='Kemo_$n';$('#dn').value='Kemo';syncUser()")
        until("a free username", 40) { isTrue("!$('#uc').disabled") }
        shot("02-username")
        js("$('#uc').click()")
        until("the tour") { isTrue("here==='chats'&&!$('#tour').hidden&&$('#tour .cardt').style.visibility===''") }
        shot("03-tour")
        js("$('#tour [data-x]').click()")
        until("the notification question") { isTrue("!$('#modal').hidden") }
        shot("04-notifications-question")
        js("$('#al').click()")

        val friend = Person("ziad_$n", 47401).signUp()
        friend.ok("c" to "request", "username" to "KEMO_$n")
        until("the friend request") { isTrue("$('[data-yes]')") }
        shot("05-friend-request")
        js("$('[data-yes]').click()")
        until("the new chat") { isTrue("$('[data-chat]')&&chatOf('ziad_$n')") && friend.friend("Kemo_$n") != null }
        js("openChat(chatOf('ziad_$n'))")
        js("$('.comp .f textarea').value='Hello <b>Ziad</b>';micIcon();send()")
        until("my message to arrive") { friend.texts("Kemo_$n") == listOf("Hello <b>Ziad</b>") }
        friend.say("Kemo_$n", "Hey! It works 🎉")
        until("the reply on screen") { isTrue("[...$$('.msgs .bub')].some(b=>b.textContent.includes('It works'))") }
        until("delivered ticks on screen") { isTrue("CH[openId].msgs.find(m=>m.me).st>=2") }

        // a real photo, larger than what fits inside a message
        val bmp = Bitmap.createBitmap(1600, 1200, Bitmap.Config.ARGB_8888)
        val g = Canvas(bmp)
        val p = Paint()
        for (y in 0 until 1200 step 4) for (x in 0 until 1600 step 4) { p.color = Color.rgb(x * 200 / 1600 + (0..55).random(), y * 200 / 1200 + (0..55).random(), (80..200).random()); g.drawRect(x.toFloat(), y.toFloat(), x + 4f, y + 4f, p) }
        val f = friend.engine.files.of("photosource").apply { outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        val size = f.length()
        check(size > Engine.INLINE)
        friend.engine.offer(Picked("ph", f, "Beach.png", "image/png"))
        friend.ok("c" to "media", "chat" to friend.chat("Kemo_$n"), "id" to "photo1", "token" to "ph")
        until("the full photo on screen", 60) { isTrue("(i=>i&&i.complete&&i.naturalWidth===1600)($('.msgs [data-id=photo1] img'))") }
        shot("06-chat")

        // voice, through the phone's real microphone path
        js("recStart()")
        until("the recording to start") { isTrue("rec.on") }
        Thread.sleep(1500)
        shot("07-recording")
        js("recStop(true)")
        until("the voice message to arrive") { friend.messages("Kemo_$n").any { it.kind == "voice" && it.complete && it.size > 500 } }

        js("$('.msgs [data-id=photo1] .pic').click()")
        until("the photo to open inside the app") { isTrue("!$('#view').hidden&&$('#view img').naturalWidth===1600") }
        shot("08-viewer"); js("closeView()")
        // a video from the friend must play inside the app and jump to its end
        val clip = friend.engine.files.of("clipsource").apply { outputStream().use { o -> ins.context.assets.open("clip.mp4").use { it.copyTo(o) } } }
        check(clip.length() > Engine.INLINE)
        friend.engine.offer(Picked("vd", clip, "Clip.mp4", "video/mp4"))
        friend.ok("c" to "media", "chat" to friend.chat("Kemo_$n"), "id" to "video1", "token" to "vd")
        until("the video to arrive", 60) { isTrue("CH[openId].msgs.some(m=>m.id==='video1'&&m.full)") }
        js("$('.msgs [data-id=video1] .pic').click()")
        fun <T> ui(f: () -> T): T { var r: T? = null; ins.runOnMainSync { r = f() }; @Suppress("UNCHECKED_CAST") return r as T }
        until("the video to play", 30) { ui { (activity.player?.currentPosition ?: 0) > 1500 } }
        ui { activity.player!!.seekTo(6500) }
        until("the video to play after a jump", 30) { ui { (activity.player?.currentPosition ?: 0) > 7000 } }
        shot("08-video")
        until("the video to close") { if (ui { activity.player != null }) { calmPhone(); shell("input keyevent KEYCODE_BACK"); Thread.sleep(2000) }; ui { activity.player == null } }
        js("$('#stkb').click()"); shot("08-stickers"); js("$('[data-stk=habibi]').click()")
        until("my sticker to arrive") { friend.messages("Kemo_$n").any { it.kind == "sticker" && it.text == "habibi" } }

        js("openRx($('.msgs [data-id=photo1]'))"); shot("08-reactions"); js("$('#rx .em button').click()")
        until("my reaction to arrive") { friend.read { it.msg("photo1") }?.reaction == "❤️" }

        js("go('style')"); shot("09-style")
        js("useTheme('Zellige')"); js("go('nearby')"); shot("10-nearby")
        js("useTheme('Silk')"); js("go('me')"); shot("11-me")
        js("go('ai')"); js("aiAsk('draw the sea')")
        until("the picture from Buzz AI") { isTrue("$('#ai-log .made img')?.naturalWidth>0") }
        js("aiAsk('hello')"); until("the answer") { isTrue("$('#ai-log').textContent.includes('You said hello')") }; shot("11-ai")
        js("storyEditor({text:'Friday at the sea'})"); shot("11-story"); js("$('#sed').close()")
        js("go('games')"); shot("11-games")
        // the song list asks the real music search; without it the page must say so and offer another try
        js("storyEditor({text:'A song'})"); js("$('[data-k=mus]').click()")
        until("the songs, or a clear word about them", 30) { isTrue("!!$('#mul .srow, #mul [data-retry]')") }; Thread.sleep(2500); shot("11-songs")
        js("closeSheet()"); js("$('#sed').close()"); Thread.sleep(700)
        // a song shared from a music app, as styled text together with a picture, must reach the page as a song
        js("window.plainShared=EV.shared;EV.shared=e=>{window.got=e.text}")
        open { action = Intent.ACTION_SEND; type = "text/plain"; putExtra(Intent.EXTRA_TEXT, android.text.SpannableString("Listen https://play.anghami.com/song/55")) }
        until("the shared song") { isTrue("window.got.includes('anghami.com/song/55')") }; js("EV.shared=plainShared")
        // showing the screen: Android asks the person, which the test answers beforehand
        shell("appops set ${ctx.packageName} PROJECT_MEDIA allow")
        js("window.seen=0;nat({c:'screen_start',chat:Object.keys(CH)[0],name:'Ziad',video:false}).then(r=>{if(!r.ok)return window.seen=-1;cast.track=cast.feed();const v=document.createElement('video');v.muted=true;v.srcObject=new MediaStream([cast.track]);v.play();v.onresize=()=>window.seen=v.videoHeight})")
        until("the picture of the screen", 30) { isTrue("seen>600") }
        js("cast.stop(true);nat({c:'call_audio',on:false})")
        js("setDock({shape:'notch',mark:'solid'})"); js("go('chats')"); shot("11-menu"); js("setDock(DOCK_START)")

        val sounds = App.of(ctx).sounds
        js("nat({c:'sounds',ring:'ring_oud',note:'note_pop'})")
        until("the chosen sounds") { sounds.ring == "ring_oud" && sounds.note == "note_pop" }
        val channel = ctx.getSystemService(NotificationManager::class.java).notificationChannels.single { it.name == "Messages" }
        check(channel.sound.toString().endsWith("note_pop") && channel.importance == NotificationManager.IMPORTANCE_HIGH) { "message channel: $channel" }

        // app closed: the message must show as a notification
        shell("input keyevent KEYCODE_HOME")
        until("the app to leave the screen") { !App.of(ctx).engine!!.visible }
        friend.say("Kemo_$n", "Are you there?")
        fun note() = notes().firstOrNull { it.notification.extras.getCharSequence("android.text")?.contains("Are you there?") == true }
        until("the message notification") { note() != null }
        assertEquals(listOf("Reply", "Mark as read"), note()!!.notification.actions.map { it.title.toString() })
        shell("cmd statusbar expand-notifications"); shot("12-notification"); shell("cmd statusbar collapse")

        friend.ok("c" to "signal", "chat" to friend.chat("Kemo_$n"), "s" to obj("k" to "ring", "id" to "call1", "video" to false))
        until("the call notification") { notes().any { it.tag == "call" } }
        until("the ringtone") { sounds.ringing }
        shot("13-call-notification")
        open { putExtra("chat", App.of(ctx).engine!!.loop.ask { App.of(ctx).engine!!.db.contacts().first().id }.get()) }
        until("the ringing screen") { isTrue("here==='call'&&$('#call').dataset.st==='ringing'") }
        shot("14-ringing")
        friend.ok("c" to "signal", "chat" to friend.chat("Kemo_$n"), "s" to obj("k" to "hang", "why" to "Call ended"))
        until("the ringtone to stop") { !sounds.ringing }
        until("the call to end") { isTrue("here!=='call'") }
        until("the missed call in the chat") { isTrue("Object.values(CH).some(c=>c.msgs.some(m=>m.k==='call'&&m.call.missed))") }
        // while a call runs, Android must see a visible microphone service, or it mutes the app in the background
        js("nat({c:'call_audio',on:true,speaker:false,chat:Object.keys(CH)[0],name:'Ziad',video:false})")
        until("the call service") { notes().any { it.id == Notifier.ONGOING } }
        val type = ctx.getSystemService(android.app.ActivityManager::class.java).let { am -> @Suppress("DEPRECATION") am.getRunningServices(50).firstOrNull { it.service.className.endsWith("CallService") } }
        check(type?.foreground == true) { "the call service is not in the foreground" }
        js("nat({c:'call_audio',on:false})")
        until("the call service to end") { notes().none { it.id == Notifier.ONGOING } }
        until("notifications to clear after reading") { notes().none { it.tag == "call" } }

        // Android stops the page's process: the app must come back by itself, signed in
        val before = activity
        ins.runOnMainSync { activity.web.loadUrl("chrome://crash") }
        until("the app to rebuild its page", 40) {
            ins.runOnMainSync { ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull()?.let { activity = it } }
            activity !== before && isTrue("here==='chats'&&ME.ready")
        }

        friend.ok("c" to "delete_account", "username" to friend.space)
        friend.stop()
    }
}
