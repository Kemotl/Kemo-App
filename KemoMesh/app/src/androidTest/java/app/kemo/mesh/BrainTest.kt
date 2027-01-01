package app.kemo.mesh

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** A real, small model is downloaded and answers on the virtual phone, in its own process. */
@RunWith(AndroidJUnit4::class)
class BrainTest {
    private val ins = InstrumentationRegistry.getInstrumentation()

    @Test fun answersWithoutInternet() {
        val small = Brain.Model("light", "https://huggingface.co/litert-community/Qwen3-0.6B-int4/resolve/677c3daa175e7950962460ef052355a7f92e3049/qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm", 347_251_840, "2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139")
        val b = Brain(ins.targetContext, listOf(small, Brain.Model("smart", small.url, small.size, "wrong")))
        b.drop()
        fun ask(t: String): JSONObject = CompletableFuture<JSONObject>().also { f -> ins.runOnMainSync { b.ask("q", JSONArray().put(obj("who" to "me", "text" to t))) { f.complete(it) } } }.get(6, TimeUnit.MINUTES)
        assertEquals("no_brain", ask("hi").getString("error"))

        assertEquals(null, b.get("light"))
        until("some of the model") { b.state().getJSONArray("list").getJSONObject(0).getLong("got") > 5_000_000 }
        b.pause()
        until("the pause") { !b.state().has("getting") }; Thread.sleep(1500)
        val got = b.state().getJSONArray("list").getJSONObject(0).getLong("got")
        b.get("light") // goes on from there
        until("the model", 240) { b.state().str("ready") == "light" && !b.state().has("getting") }
        assertTrue(got in 5_000_000 until small.size)

        val said = ask("What is the capital of France?")
        assertTrue(said.toString(), said.getBoolean("ok") && said.getString("text").contains("Paris"))
        b.drop()
        assertEquals("no_brain", ask("hi").getString("error"))
    }
}
