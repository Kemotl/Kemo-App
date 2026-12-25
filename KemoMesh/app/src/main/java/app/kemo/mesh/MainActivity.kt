package app.kemo.mesh

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.Gravity
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.io.InputStream
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/** Hosts the design (assets/index.html) and connects it to the engine. */
class MainActivity : ComponentActivity() {
    lateinit var web: WebView; private set
    private val work = Executors.newSingleThreadExecutor()
    private val updates by lazy { Updates(this) }
    private var release: Updates.Release? = null
    private var insets = "" // kept, because the first measurement comes before the page has loaded
    private val engine get() = App.of(this).engine

    private var onPermission: ((Boolean) -> Unit)? = null
    private val permission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r -> onPermission?.invoke(r.values.all { it }); onPermission = null }
    private val photos = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(20)) { take(it) }
    private val documents = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { take(it) }
    private var shot: Uri? = null
    private val camera = registerForActivityResult(ActivityResultContracts.TakePicture()) { ok -> take(if (ok) listOfNotNull(shot) else emptyList()) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        val problem = App.of(this).problem ?: webViewProblem()
        if (problem != null) return setContentView(TextView(this).apply { text = problem; textSize = 18f; gravity = Gravity.CENTER; setPadding(64, 64, 64, 64); setTextColor(Color.WHITE); setBackgroundColor(0xFF0B0818.toInt()) })
        KeepAlive.start(this)
        val root = FrameLayout(this).apply { setBackgroundColor(0xFF0B0818.toInt()) }
        web = screen()
        root.addView(web)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, i ->
            val bars = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = i.getInsets(WindowInsetsCompat.Type.ime()).bottom
            v.setPadding(0, 0, 0, ime)
            val d = resources.displayMetrics.density
            insets = "window.setInsets&&setInsets(${bars.top / d},${if (ime > 0) 0 else (bars.bottom / d).toInt()})"
            js(insets)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = web.evaluateJavascript("goBack()") { if (it != "true") moveTaskToBack(true) }
        })
        engine!!.screen = { m -> runOnUiThread { js("fromEngine($m)") } }
        if (savedInstanceState == null) route(intent)
    }

    private fun webViewProblem(): String? {
        val v = WebViewCompat.getCurrentWebViewPackage(this)?.versionName
        val major = v?.substringBefore('.')?.toIntOrNull() ?: 0
        return if (major >= 111 && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) null
        else "Buzz needs a newer \"Android System WebView\" (111 or later, this phone has ${v ?: "none"}). Update it in your app store, then open Buzz again."
    }

    private fun js(s: String) = web.evaluateJavascript(s, null)

    @SuppressLint("SetJavaScriptEnabled")
    private fun screen() = WebView(this).apply {
        setBackgroundColor(0xFF0B0818.toInt())
        overScrollMode = WebView.OVER_SCROLL_NEVER
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        settings.textZoom = 100 // the app has its own text size setting
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST) return WebResourceResponse("text/plain", null, 403, "Blocked", emptyMap(), "".byteInputStream())
                return if (r.url.path?.startsWith("/media/") == true) media(r) else assets.shouldInterceptRequest(r.url)
            }
            override fun onPageFinished(v: WebView, url: String) = js(insets)
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == HOST) return false
                if (r.url.scheme in setOf("http", "https")) startActivity(Intent(Intent.ACTION_VIEW, r.url))
                return true
            }
        }
        webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(r: PermissionRequest) {
                val need = r.resources.mapNotNull {
                    when (it) {
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
                        else -> null
                    }
                }
                if (r.origin.host != HOST || need.size != r.resources.size) return r.deny()
                ask(need) { if (it) r.grant(r.resources) else r.deny() }
            }
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.e("buzz-screen", "${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                return true
            }
        }
        WebViewCompat.addWebMessageListener(this, "buzz", setOf("https://$HOST")) { _, m, _, main, _ -> if (main) fromScreen(JSONObject(m.data!!)) }
        loadUrl("https://$HOST/assets/index.html")
    }

    private fun ask(p: List<String>, done: (Boolean) -> Unit) {
        val missing = p.filter { ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isEmpty()) return done(true)
        onPermission?.invoke(false)
        onPermission = done
        permission.launch(missing.toTypedArray())
    }

    /** Streams a photo, video or voice note to the page, including the byte ranges that video seeking needs. */
    private fun media(r: WebResourceRequest): WebResourceResponse {
        val gone = WebResourceResponse("text/plain", null, 404, "Not found", emptyMap(), "".byteInputStream())
        val id = r.url.lastPathSegment ?: return gone
        val e = engine ?: return gone
        if (!validId(id)) return gone
        val f = if (r.url.getQueryParameter("thumb") != null) e.files.thumb(id) else e.files.of(id)
        if (!f.exists()) return gone
        val type = r.url.getQueryParameter("type")?.takeIf { Regex("^(image|video|audio)/[\\w.+-]+$").matches(it) } ?: "application/octet-stream"
        val size = f.length()
        val range = Regex("bytes=(\\d+)-(\\d*)").matchEntire(r.requestHeaders["Range"] ?: r.requestHeaders["range"] ?: "")
        if (range == null) return WebResourceResponse(type, null, 200, "OK", mapOf("Accept-Ranges" to "bytes", "Content-Length" to "$size"), f.inputStream())
        val from = range.groupValues[1].toLong()
        val to = range.groupValues[2].toLongOrNull()?.coerceAtMost(size - 1) ?: (size - 1)
        if (from > to) return gone
        val s = f.inputStream().apply { channel.position(from) }
        return WebResourceResponse(type, null, 206, "Partial Content", mapOf("Accept-Ranges" to "bytes", "Content-Range" to "bytes $from-$to/$size", "Content-Length" to "${to - from + 1}"), Limited(s, to - from + 1))
    }

    private class Limited(private val s: InputStream, private var left: Long) : InputStream() {
        override fun read(): Int = if (left <= 0) -1 else s.read().also { if (it >= 0) left-- }
        override fun read(b: ByteArray, o: Int, n: Int): Int {
            if (left <= 0) return -1
            return s.read(b, o, minOf(n.toLong(), left).toInt()).also { if (it > 0) left -= it }
        }
        override fun close() = s.close()
    }

    // ---------- requests from the page ----------
    private fun fromScreen(m: JSONObject) {
        val n = m.optInt("n")
        fun answer(r: JSONObject) = runOnUiThread { if (!isDestroyed) js("fromEngine(${r.put("t", "answer").put("n", n)})") }
        val e = engine ?: return
        when (m.optString("c")) {
            "intent" -> { answer(obj("ok" to true, "go" to goto)); goto = null }
            "pick" -> { answer(obj("ok" to true)); pick(m.getString("kind")) }
            "file_open" -> file(m, ::answer) { startActivity(e.files.open(it)) }
            "file_save" -> file(m, ::answer) { e.files.save(it) }
            "settings" -> answer(obj("ok" to true, "version" to BuildConfig.VERSION_NAME, "battery" to getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName),
                "notify" to (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)))
            "notify" -> if (Build.VERSION.SDK_INT >= 33) ask(listOf(Manifest.permission.POST_NOTIFICATIONS)) { answer(obj("ok" to it)) } else answer(obj("ok" to true))
            "notify_settings" -> { startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)); answer(obj("ok" to true)) }
            "battery" -> { battery(); answer(obj("ok" to true)) }
            "update_check" -> work.execute {
                try {
                    release = updates.newest()
                    answer(obj("ok" to true, "found" to (release != null), "notes" to release?.notes, "size" to release?.size))
                } catch (x: java.io.IOException) { answer(obj("ok" to false, "error" to "offline")) }
            }
            "update_get" -> work.execute {
                try {
                    val i = updates.download(release!!) { p -> runOnUiThread { js("fromEngine({t:'update_progress',p:$p})") } }
                    runOnUiThread { startActivity(i) }
                    answer(obj("ok" to true))
                } catch (x: java.io.IOException) { answer(obj("ok" to false, "error" to "offline")) }
            }
            "call_audio" -> { audio(m.getBoolean("on"), m.optBoolean("speaker")); answer(obj("ok" to true)) }
            else -> e.command(m, ::answer)
        }
    }

    private fun file(m: JSONObject, answer: (JSONObject) -> Unit, f: (Msg) -> Unit) {
        val e = engine!!
        e.loop.post {
            val msg = e.db.msg(m.getString("id"))
            if (msg == null || !msg.complete && !msg.mine) return@post answer(obj("ok" to false, "error" to "This file has not arrived yet"))
            try {
                f(msg)
                answer(obj("ok" to true))
            } catch (x: Exception) {
                Log.w("buzz", "file action failed", x)
                answer(obj("ok" to false, "error" to if (x is UnsupportedOperationException) x.message else "No app on this phone could do that"))
            }
        }
    }

    private fun pick(kind: String) {
        when (kind) {
            "photo" -> photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
            "file" -> documents.launch(arrayOf("*/*"))
            "camera" -> ask(listOf(Manifest.permission.CAMERA)) { ok ->
                if (!ok) return@ask js("fromEngine({t:'toast',text:'Allow the camera to take a photo'})")
                val f = File(File(cacheDir, "shared").apply { mkdirs() }, "Photo ${System.currentTimeMillis()}.jpg")
                shot = FileProvider.getUriForFile(this, "$packageName.files", f).also { camera.launch(it) }
            }
        }
    }

    private fun take(uris: List<Uri>) {
        if (uris.isEmpty()) return
        js("fromEngine({t:'toast',text:'Preparing...'})")
        work.execute {
            val list = JSONArray()
            for (u in uris) try {
                val p = engine!!.files.import(u)
                engine!!.offer(p)
                list.put(obj("token" to p.token, "name" to p.name, "size" to p.file.length(), "mime" to p.mime))
            } catch (x: Exception) {
                Log.w("buzz", "could not read a picked file", x)
                runOnUiThread { js("fromEngine({t:'toast',text:'One file could not be read'})") }
            }
            if (list.length() > 0) runOnUiThread { js("fromEngine({t:'picked',list:$list})") }
        }
    }

    @SuppressLint("BatteryLife") // a messenger without push must stay connected
    private fun battery() {
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (x: android.content.ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
    }

    private fun audio(on: Boolean, speaker: Boolean) {
        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        am.mode = if (on) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_NORMAL
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 31) {
            if (!on) return am.clearCommunicationDevice()
            val want = if (speaker) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
            am.availableCommunicationDevices.firstOrNull { it.type == want }?.let { am.setCommunicationDevice(it) }
        } else {
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = on && speaker
        }
    }

    // ---------- life of the screen ----------
    private fun route(i: Intent) {
        val chat = i.getStringExtra("chat") ?: return
        goto = obj("t" to "goto", "chat" to chat, "accept" to i.getBooleanExtra("accept", false))
        js("window.fromEngine&&fromEngine({t:'intent'})") // a page that is still loading asks for it itself
    }
    private var goto: JSONObject? = null

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); if (::web.isInitialized) route(intent) }
    override fun onStart() { super.onStart(); engine?.visible = true; App.of(this).alerts.stopRinging() }
    override fun onStop() { super.onStop(); engine?.visible = false }
    override fun onDestroy() {
        super.onDestroy()
        if (::web.isInitialized) { engine?.screen = null; web.destroy() }
        work.shutdown()
    }

    private companion object { const val HOST = "appassets.androidplatform.net" }
}
