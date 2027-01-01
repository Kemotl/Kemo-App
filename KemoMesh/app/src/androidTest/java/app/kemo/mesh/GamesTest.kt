package app.kemo.mesh

import android.content.Intent
import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.junit.Test
import org.junit.runner.RunWith

/** Every game starts, draws and closes on a phone. It needs no account and no server. */
@RunWith(AndroidJUnit4::class)
class GamesTest {
    private val ins = InstrumentationRegistry.getInstrumentation()
    private val ctx = ins.targetContext
    private lateinit var activity: MainActivity

    private fun js(s: String): String {
        val f = CompletableFuture<String>()
        ins.runOnMainSync { activity.web.evaluateJavascript(s) { f.complete(it) } }
        return f.get(25, TimeUnit.SECONDS)
    }

    private fun isTrue(s: String) = js("(()=>{try{return !!($s)}catch(e){return false}})()") == "true"
    private fun log(s: String) { android.util.Log.i("buzz-screen", s) }

    private fun shot(name: String) {
        val b = ins.uiAutomation.takeScreenshot() ?: return
        File(ctx.getExternalFilesDir("shots"), "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 90, it) }
    }

    @Test fun everyGameDraws() {
        ins.uiAutomation.executeShellCommand("pm grant ${ctx.packageName} android.permission.POST_NOTIFICATIONS").close()
        ctx.startActivity(Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        until("the app to open", 40) {
            ins.runOnMainSync { ActivityLifecycleMonitorRegistry.getInstance().getActivitiesInStage(Stage.RESUMED).filterIsInstance<MainActivity>().firstOrNull()?.let { activity = it } }
            ::activity.isInitialized
        }
        until("the page", 40) { isTrue("document.documentElement.classList.contains('native')&&here==='sign'") }
        js("set({motion:'low',move:false});learned=0;tune();keep('gamequiet',true)") // the virtual phone draws without a graphics chip
        for ((game, more) in listOf("ludo" to "", "snakes" to "", "slash" to "", "tower" to "", "hockey" to "", "tanks" to "", "penalty" to "", "fly" to "", "maze" to "", "maze" to ",mode:'escape'", "kart" to "", "strike" to "")) {
            log("starting $game $more")
            js("startGame('$game',{...picked3('$game'),level:'easy',seed:5,players:[{n:'Kemo',c:'#5b3df5',me:1}],bots:botsFor('$game',{})$more})")
            until("$game to draw", 60) { isTrue("$('#game3')?.run&&$('#game3').$game&&(FLAT3.includes('$game')||$('#game3').gl.info.render.calls>2)") }
            log("$game draws: " + js("JSON.stringify($('#game3').gl?.info.render||0)")); Thread.sleep(2000); shot("20-$game${more.filter(Char::isLetter)}")
            if (game == "fly") { // a real finger, not a call from the test: the taps once went to the page behind the game
                val m = ctx.resources.displayMetrics
                // the virtual phone's own home screen sometimes hangs, and its warning then lies over the game and takes the tap
                until("the tap to start the flight", 30) {
                    ins.uiAutomation.executeShellCommand("am force-stop com.google.android.apps.nexuslauncher").close(); Thread.sleep(700)
                    ins.uiAutomation.executeShellCommand("input tap ${m.widthPixels / 2} ${m.heightPixels / 2}").close(); Thread.sleep(700)
                    isTrue("$('#game3').fly.go")
                }
            }
            js("$('#game3').close()"); Thread.sleep(1000); log("$game closed")
        }
    }
}
