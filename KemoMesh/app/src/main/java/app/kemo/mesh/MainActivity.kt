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
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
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
    private val one = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { take(listOfNotNull(it)) }
    private var shot: Uri? = null
    private val film = registerForActivityResult(ActivityResultContracts.CaptureVideo()) { ok -> take(if (ok) listOfNotNull(shot) else emptyList()) }
    private val scan = registerForActivityResult(ScanContract()) { r -> r.contents?.let { js("fromEngine(${obj("t" to "scanned", "qr" to it)})") } }
    private val camera = registerForActivityResult(ActivityResultContracts.TakePicture()) { ok -> take(if (ok) listOfNotNull(shot) else emptyList()) }

    // ---------- showing the screen in a call ----------
    private var cast: ScreenCast? = null
    private var onScreenAsk: ((Intent?) -> Unit)? = null
    private val screenAsk = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r -> onScreenAsk?.invoke(r.data.takeIf { r.resultCode == RESULT_OK }); onScreenAsk = null }
    private fun startCast(chat: String, name: String, video: Boolean, done: (Boolean) -> Unit) {
        if (cast != null) return done(false)
        onScreenAsk = { allowed ->
            if (allowed == null) done(false) else {
                CallService.onScreen = {
                    try { cast = ScreenCast(this, allowed) { cast = null; js("fromEngine({t:'cast_off'})") }; done(true) }
                    catch (x: SecurityException) { Log.w("buzz", "Android did not give the screen", x); done(false) }
                }
                CallService.start(this, chat, name, video, screen = true)
            }
        }
        screenAsk.launch(getSystemService(android.media.projection.MediaProjectionManager::class.java).createScreenCaptureIntent())
    }
    private fun screenPicture(seen: Int): WebResourceResponse {
        val p = cast?.next(seen) ?: return WebResourceResponse("image/jpeg", null, 204, "Nothing new", emptyMap(), "".byteInputStream())
        return WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "no-store", "X-N" to "${p.first}"), p.second.inputStream())
    }

    // ---------- app lock: the phone's own fingerprint, face or PIN ----------
    private val prefs get() = getSharedPreferences("lock", Context.MODE_PRIVATE)
    private val keyguard get() = getSystemService(android.app.KeyguardManager::class.java)
    private var cover: android.view.View? = null
    private var onConfirm: ((Boolean) -> Unit)? = null
    private val confirmOwner = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r -> onConfirm?.invoke(r.resultCode == RESULT_OK); onConfirm = null }

    /** Asks for the phone's fingerprint, face or PIN. */
    @Suppress("DEPRECATION")
    private fun confirm(title: String, done: (Boolean) -> Unit) {
        val i = keyguard.createConfirmDeviceCredentialIntent(title, null) ?: return done(true) // no screen lock: nothing to ask
        onConfirm?.invoke(false)
        onConfirm = done
        confirmOwner.launch(i)
    }

    /** This app's own installer, so a friend can get it without internet. */
    private fun shareApp() = work.execute {
        val f = File(File(cacheDir, "shared/app").apply { mkdirs() }, "Buzz.apk")
        File(applicationInfo.sourceDir).copyTo(f, overwrite = true)
        val uri = FileProvider.getUriForFile(this, "$packageName.files", f)
        val send = Intent(Intent.ACTION_SEND).setType("application/vnd.android.package-archive").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runOnUiThread { if (!isDestroyed) startActivity(Intent.createChooser(send, "Send Buzz")) }
    }
    private var asking = false
    private val unlock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        asking = false
        if (r.resultCode == RESULT_OK) {
            unlocked = true
            (cover?.parent as? android.view.ViewGroup)?.removeView(cover)
            cover = null
            engine?.visible = true
        }
    }

    private fun needsUnlock() = prefs.getBoolean("on", false) && keyguard.isDeviceSecure &&
        (!unlocked || (leftAt > 0 && android.os.SystemClock.elapsedRealtime() - leftAt > 30_000))

    private fun lockScreen() {
        closeVideo()
        unlocked = false
        if (cover == null) cover = TextView(this).apply {
            text = "Buzz is locked.\nTap to unlock."; textSize = 20f; gravity = Gravity.CENTER
            setTextColor(Color.WHITE); setBackgroundColor(0xFF0B0818.toInt())
            setOnClickListener { askUnlock() }
        }.also { addContentView(it, FrameLayout.LayoutParams(-1, -1)) }
        engine?.visible = false
        askUnlock()
    }

    @Suppress("DEPRECATION")
    private fun askUnlock() {
        if (asking) return
        val i = keyguard.createConfirmDeviceCredentialIntent("Unlock Buzz", null) ?: return
        asking = true
        unlock.launch(i)
    }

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
            override fun handleOnBackPressed() {
                if (cover != null) moveTaskToBack(true) else if (playerCover != null) closeVideo() else web.evaluateJavascript("goBack()") { if (it != "true") moveTaskToBack(true) }
            }
        })
        attach()
        App.of(this).onNewEngine = { attach(); web.reload() }
        App.of(this).brain.tell = { m -> if (!isDestroyed) js("fromEngine($m)") }
        if (savedInstanceState == null) route(intent)
    }

    private fun attach() = engine!!.let { e -> e.screen = { m -> runOnUiThread { js("fromEngine($m)") } }; e.visible = lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED) }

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
        settings.setSupportZoom(false)
        settings.textZoom = 100 // the app has its own text size setting
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
        webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST && player2 && SONG_HOSTS.any { h -> r.url.host == h || r.url.host.orEmpty().endsWith(".$h") } && r.url.scheme == "https") return null // the song's own player, only while a story shows it
                if (r.url.host != HOST) return WebResourceResponse("text/plain", null, 403, "Blocked", emptyMap(), "".byteInputStream())
                if (r.url.path?.startsWith("/wall/") == true) return wall(r.url.lastPathSegment.orEmpty())
                if (r.url.path?.startsWith("/screen/") == true) return screenPicture(r.url.lastPathSegment?.toIntOrNull() ?: 0)
                return if (r.url.path?.startsWith("/media/") == true) media(r) else assets.shouldInterceptRequest(r.url)
            }
            override fun onPageFinished(v: WebView, url: String) = js(insets)
            /** Android can stop the part that draws the page, mostly when memory runs out in a heavy game. Without this the whole app would close. */
            override fun onRenderProcessGone(v: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean {
                if (v !== web || isDestroyed) return true
                (v.parent as? android.view.ViewGroup)?.removeView(v)
                requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                val now = android.os.SystemClock.elapsedRealtime()
                if (now - drawnAgainAt < 10_000) finish() else { drawnAgainAt = now; recreate() }
                return true
            }
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == HOST || !r.isForMainFrame) return false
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
        val f = if (id.startsWith("p_")) e.photo(id.drop(2)) ?: return gone else if (r.url.getQueryParameter("thumb") != null) e.files.thumb(id) else e.files.of(id)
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

    // ---------- videos play in the phone's own player, over the chat: it reads every format the gallery reads ----------
    var player: android.widget.VideoView? = null; private set
    private var playerCover: android.view.View? = null

    private fun play(msg: Msg) {
        closeVideo()
        val e = engine ?: return
        Log.i("buzz", "video open ${msg.id} ${e.files.of(msg.id).length()} bytes")
        val box = FrameLayout(this).apply { setBackgroundColor(Color.BLACK); isClickable = true }
        // an open keyboard would stay over the video and take the first press of Back
        (getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager).hideSoftInputFromWindow(web.windowToken, 0)
        web.clearFocus()
        val v = android.widget.VideoView(this)
        box.addView(v, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
        fun glass(r: Int) = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TL_BR, intArrayOf(0x55FFFFFF, 0x1FFFFFFF, 0x38FFFFFF)).apply { cornerRadius = dp(r).toFloat(); setStroke(dp(1), 0x66FFFFFF) }
        fun icon(res: Int, label: String, f: () -> Unit) = android.widget.ImageButton(this).apply { setImageResource(res); contentDescription = label; background = glass(26); scaleType = android.widget.ImageView.ScaleType.CENTER; setOnClickListener { f() } }
        fun tryTo(f: () -> Unit) = try { f() } catch (x: Exception) { Log.w("buzz", "video action failed", x); toast("No app on this phone could do that") }
        val top = android.widget.LinearLayout(this).apply { setPadding(dp(14), 0, dp(14), 0) }
        fun round() = android.widget.LinearLayout.LayoutParams(dp(52), dp(52)).apply { marginStart = dp(10) }
        top.addView(icon(R.drawable.ic_close, "Close") { closeVideo() }, android.widget.LinearLayout.LayoutParams(dp(52), dp(52)))
        top.addView(android.view.View(this), android.widget.LinearLayout.LayoutParams(0, 1, 1f))
        top.addView(icon(R.drawable.ic_share, "Share") { tryTo { startActivity(e.files.share(msg)) } }, round())
        top.addView(icon(R.drawable.ic_save, "Save") { tryTo { e.files.save(msg); toast("Saved to Downloads/Buzz") } }, round())
        box.addView(top, FrameLayout.LayoutParams(-1, -2, Gravity.TOP).apply { topMargin = dp(48) })
        lateinit var toggle: android.widget.ImageButton
        fun showPlaying(on: Boolean) { toggle.setImageResource(if (on) R.drawable.ic_pause else R.drawable.ic_play); toggle.contentDescription = if (on) "Pause" else "Play" }
        toggle = icon(R.drawable.ic_pause, "Pause") { if (v.isPlaying) { v.pause(); showPlaying(false) } else { v.start(); showPlaying(true) } }
        fun clock() = android.widget.TextView(this).apply { setTextColor(Color.WHITE); textSize = 13f; fontFeatureSettings = "tnum"; text = "0:00" }
        fun mmss(ms: Int) = "${ms / 60000}:${(ms / 1000 % 60).toString().padStart(2, '0')}"
        val at = clock()
        val len = clock()
        val seek = android.widget.SeekBar(this).apply { max = 1000; progressTintList = android.content.res.ColorStateList.valueOf(Color.WHITE); thumbTintList = progressTintList }
        seek.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(s: android.widget.SeekBar, p: Int, user: Boolean) { if (user && v.duration > 0) v.seekTo((v.duration.toLong() * p / 1000).toInt()) }
            override fun onStartTrackingTouch(s: android.widget.SeekBar) {}
            override fun onStopTrackingTouch(s: android.widget.SeekBar) {}
        })
        val bottom = android.widget.LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; background = glass(36); setPadding(dp(8), dp(8), dp(18), dp(8)) }
        bottom.addView(toggle, android.widget.LinearLayout.LayoutParams(dp(52), dp(52)).apply { marginEnd = dp(12) })
        bottom.addView(at)
        bottom.addView(seek, android.widget.LinearLayout.LayoutParams(0, -2, 1f))
        bottom.addView(len)
        box.addView(bottom, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { setMargins(dp(12), 0, dp(12), dp(56)) })
        // a tap on the picture hides the controls, another brings them back
        box.setOnClickListener { val show = top.visibility != android.view.View.VISIBLE; for (x in listOf(top, bottom)) x.visibility = if (show) android.view.View.VISIBLE else android.view.View.INVISIBLE }
        v.setOnTouchListener { _, ev -> if (ev.action == android.view.MotionEvent.ACTION_UP) box.performClick(); true }
        v.setOnCompletionListener { showPlaying(false) }
        val tick = object : Runnable {
            override fun run() {
                if (player !== v) return
                if (v.duration > 0) { at.text = mmss(v.currentPosition); len.text = mmss(v.duration); if (!seek.isPressed) seek.progress = (v.currentPosition * 1000L / v.duration).toInt() }
                v.postDelayed(this, 250)
            }
        }
        v.post(tick)
        v.setOnPreparedListener { Log.i("buzz", "video ready, ${it.duration} ms"); v.start() }
        v.setOnErrorListener { _, what, extra -> Log.w("buzz", "video error $what $extra"); closeVideo(); tryTo { startActivity(e.files.open(msg)) }; true }
        v.setVideoPath(e.files.of(msg.id).path)
        addContentView(box, FrameLayout.LayoutParams(-1, -1))
        player = v
        playerCover = box
        v.requestFocus()
    }

    private fun act(f: () -> Unit) = runOnUiThread { try { f() } catch (x: android.content.ActivityNotFoundException) { toast("No app on this phone could open that") } }
    private var player2 = false // a story is showing a song's player
    /** Where the phone is, from its network or SIM card. The language says little: many phones in Egypt are set to American English. */
    private fun country(): String {
        val t = getSystemService(android.telephony.TelephonyManager::class.java)
        return listOf(t?.networkCountryIso, t?.simCountryIso).firstOrNull { !it.isNullOrBlank() } ?: java.util.TimeZone.getDefault().id.let { if (it == "Africa/Cairo" || it == "Egypt") "eg" else java.util.Locale.getDefault().country.ifBlank { "eg" } }
    }

    private fun toast(t: String) = android.widget.Toast.makeText(this, t, android.widget.Toast.LENGTH_SHORT).show()

    private fun closeVideo() {
        player?.stopPlayback()
        (playerCover?.parent as? android.view.ViewGroup)?.removeView(playerCover)
        player = null
        playerCover = null
    }

    // ---------- requests from the page ----------
    private fun fromScreen(m: JSONObject) {
        val n = m.optInt("n")
        fun answer(r: JSONObject) = runOnUiThread { if (!isDestroyed) js("fromEngine(${r.put("t", "answer").put("n", n)})") }
        val e = engine ?: return
        when (m.optString("c")) {
            "intent" -> { answer(obj("ok" to true, "go" to goto)); goto = null }
            "pick" -> { answer(obj("ok" to true)); wallFor = if (m.getString("kind") == "wallpaper") m.str("chat")?.takeIf { wallName.matches(it) } else null; pick(m.getString("kind")) }
            "walls" -> {
                val walls = JSONObject()
                val presets = JSONObject()
                File(filesDir, "wall").listFiles()?.forEach { if (it.name.endsWith(".jpg")) walls.put(it.name.removeSuffix(".jpg"), it.lastModified()) else presets.put(it.name.removeSuffix(".txt"), it.readText()) }
                answer(obj("ok" to true, "walls" to walls, "presets" to presets))
            }
            "wall_clear" -> {
                m.str("chat")?.takeIf { wallName.matches(it) }?.let { val w = m.optString("w").take(30); e.files.setWall(it, w, ByteArray(0)); e.shareWall(it, w) }
                answer(obj("ok" to true))
            }
            "shot_part" -> {
                val f = e.files.of(m.getString("token"))
                work.execute {
                    val b = android.util.Base64.decode(m.getString("data"), android.util.Base64.DEFAULT)
                    if (m.getInt("i") == 0) f.writeBytes(b) else f.appendBytes(b)
                    answer(obj("ok" to true))
                }
            }
            "shot_done" -> work.execute {
                val token = m.getString("token")
                val f = e.files.of(token)
                e.offer(Picked(token, f, m.getString("name"), m.getString("mime")))
                answer(obj("ok" to true, "size" to f.length()))
            }
            "song_player" -> { player2 = m.getBoolean("on"); answer(obj("ok" to true)) }
            "song_open" -> { if (Engine.SONG.matches(m.getString("url"))) act { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(m.getString("url")))) }; answer(obj("ok" to true)) }
            "song_search" -> work.execute { answer(try { Songs.search(m.optString("text"), country()) } catch (x: java.io.IOException) { obj("ok" to false, "error" to "offline") } catch (x: org.json.JSONException) { obj("ok" to false, "error" to "The song search did not answer. Try again.") }) }
            "song_app" -> {
                val (pack, page) = Songs.app(m.getString("app"), m.optString("text")) ?: return answer(obj("ok" to false))
                act { startActivity((if (m.optString("text").isBlank()) packageManager.getLaunchIntentForPackage(pack) else null) ?: Intent(Intent.ACTION_VIEW, Uri.parse(page))) }
                answer(obj("ok" to true))
            }
            "song_clip" -> { // read only when the user comes back from picking a song
                val t = (getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()?.take(1000).orEmpty()
                answer(obj("ok" to true, "text" to t.takeIf { Songs.link(it) }))
            }
            "song_find" -> work.execute { answer(try { Songs.find(m.getString("text"), country()) } catch (x: java.io.IOException) { obj("ok" to false, "error" to "offline") }) }
            "google_open" -> {
                val state = Crypto.hex(Box.random(16)) // only the answer to this very request is accepted
                getSharedPreferences("google", Context.MODE_PRIVATE).edit().putString("state", state).putLong("at", System.currentTimeMillis()).apply()
                act { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Config.WEB + "/google/start").buildUpon().appendQueryParameter("key", e.pub).appendQueryParameter("state", state).build())) }
                answer(obj("ok" to true))
            }
            "link_open" -> { val u = Uri.parse(m.getString("url")); if (u.scheme in setOf("http", "https")) act { startActivity(Intent(Intent.ACTION_VIEW, u)) }; answer(obj("ok" to true)) }
            "ai_save" -> {
                val id = m.getString("id")
                if (!id.startsWith("ai_") || !validId(id) || !e.files.of(id).exists()) return answer(obj("ok" to false, "error" to "That picture is no longer on this phone"))
                work.execute { answer(try { e.files.save(Msg(id, "", true, "photo", name = "Buzz AI ${System.currentTimeMillis()}.jpg", mime = "image/jpeg")); obj("ok" to true) } catch (x: Exception) { Log.w("buzz", "could not save", x); obj("ok" to false, "error" to "It could not be saved") }) }
            }
            "orient" -> { runOnUiThread { requestedOrientation = if (m.getBoolean("land")) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }; answer(obj("ok" to true)) }
            "widget_add" -> answer(obj("ok" to Widgets.add(this, m.getString("kind"))))
            "share_app" -> { answer(obj("ok" to true)); shareApp() }
            "secure" -> {
                runOnUiThread { if (m.getBoolean("on")) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
                answer(obj("ok" to true))
            }
            "chat_unlock" -> runOnUiThread { confirm("Open locked chat") { answer(obj("ok" to it)) } }
            "chat_lock" -> {
                val chat = m.str("chat")?.takeIf { wallName.matches(it) } ?: return answer(obj("ok" to false))
                val on = m.getBoolean("on")
                if (on && !keyguard.isDeviceSecure) return answer(obj("ok" to false, "error" to "Set a screen lock on this phone first"))
                runOnUiThread { confirm(if (on) "Lock this chat" else "Remove the lock") { ok -> if (ok) e.loop.post { e.db.set("lock:$chat", if (on) "1" else null) }; answer(obj("ok" to ok)) } }
            }
            "video_play" -> file(m, ::answer) { msg -> runOnUiThread { if (!isDestroyed) play(msg) } }
            "file_open" -> file(m, ::answer) { startActivity(e.files.open(it)) }
            "file_share" -> file(m, ::answer) { startActivity(e.files.share(it)) }
            "file_save" -> file(m, ::answer) { e.files.save(it) }
            "lock" -> {
                if (m.has("on")) {
                    if (m.getBoolean("on") && !keyguard.isDeviceSecure) return answer(obj("ok" to false, "error" to "Set a screen lock on this phone first"))
                    prefs.edit().putBoolean("on", m.getBoolean("on")).apply()
                    unlocked = true
                }
                answer(obj("ok" to true, "on" to prefs.getBoolean("on", false)))
            }
            "scan" -> { answer(obj("ok" to true)); scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Point at the code on your other phone").setBeepEnabled(false).setOrientationLocked(true).setCaptureActivity(ScanScreen::class.java)) }
            "qr" -> answer(obj("ok" to true, "rows" to qr(m.getString("text"))))
            "sounds" -> {
                val s = App.of(this).sounds
                m.str("ring")?.let { s.ring = it; s.preview("ring", it) }
                m.str("note")?.let { s.note = it; App.of(this).alerts.messageSound(); s.preview("note", it) }
                if (m.optBoolean("stop")) s.stop()
                answer(obj("ok" to true, "ring" to s.ring, "note" to s.note, "rings" to JSONArray(Sounds.RINGS), "notes" to JSONArray(Sounds.NOTES)))
            }
            "specs" -> {
                val am = getSystemService(android.app.ActivityManager::class.java)
                val mem = android.app.ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
                @Suppress("DEPRECATION")
                answer(obj("ok" to true, "ram" to mem.totalMem / 1048576, "low" to am.isLowRamDevice, "cores" to Runtime.getRuntime().availableProcessors(), "sdk" to Build.VERSION.SDK_INT,
                    "perf" to (if (Build.VERSION.SDK_INT >= 31) Build.VERSION.MEDIA_PERFORMANCE_CLASS else 0), "hz" to windowManager.defaultDisplay.refreshRate.toInt(),
                    "ghz" to maxClock(), "saver" to getSystemService(PowerManager::class.java).isPowerSaveMode))
            }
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
            "call_audio" -> {
                audio(m.getBoolean("on"), m.optBoolean("speaker"))
                if (m.getBoolean("on")) CallService.start(this, m.optString("chat"), m.optString("name"), m.optBoolean("video"), cast != null) else { cast?.stop(); CallService.stop(this) }
                answer(obj("ok" to true))
            }
            "brain" -> { val b = App.of(this).brain; val why = when (m.optString("do")) { "get" -> b.get(m.getString("kind")); "pause" -> { b.pause(); null }; "drop" -> { b.drop(); null }; "hush" -> { b.hush(); null }; else -> null }; answer(if (why == null) b.state() else obj("ok" to false, "error" to why)) }
            "brain_ask" -> App.of(this).brain.ask(m.getString("id"), m.getJSONArray("turns"), ::answer)
            "screen_start" -> startCast(m.optString("chat"), m.optString("name"), m.optBoolean("video")) { answer(obj("ok" to it)) }
            "screen_stop" -> { cast?.stop(); answer(obj("ok" to true)) }
            // talking during a game: the same echo cancelling as a call, on the loudspeaker
            "game_voice" -> { audio(m.getBoolean("on"), true); answer(obj("ok" to true)) }
            else -> e.command(m, ::answer)
        }
    }

    private fun file(m: JSONObject, answer: (JSONObject) -> Unit, f: (Msg) -> Unit) {
        val e = engine!!
        e.loop.post {
            val msg = e.db.msg(m.getString("id"))
            if (msg == null || !msg.complete && !msg.mine) return@post answer(obj("ok" to false, "error" to "This file has not arrived yet"))
            if (e.db.get("once:${msg.id}") != null) return@post answer(obj("ok" to false, "error" to "This photo can be seen only once"))
            try {
                f(msg)
                answer(obj("ok" to true))
            } catch (x: Exception) {
                Log.w("buzz", "file action failed", x)
                answer(obj("ok" to false, "error" to if (x is UnsupportedOperationException) x.message else "No app on this phone could do that"))
            }
        }
    }

    /** The code as rows of 0 and 1, which the page draws. */
    private fun qr(text: String): JSONArray {
        val m = com.google.zxing.qrcode.encoder.Encoder.encode(text, com.google.zxing.qrcode.decoder.ErrorCorrectionLevel.M).matrix
        return JSONArray((0 until m.height).map { y -> (0 until m.width).joinToString("") { x -> m.get(x, y).toString() } })
    }

    /** The fastest core in MHz, or 0 when the phone does not tell. */
    private fun maxClock(): Int = (0 until Runtime.getRuntime().availableProcessors()).maxOf {
        runCatching { File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toInt() / 1000 }.getOrDefault(0)
    }

    private fun wall(chat: String): WebResourceResponse {
        val f = File(filesDir, "wall/$chat.jpg")
        return if (wallName.matches(chat) && f.isFile) WebResourceResponse("image/jpeg", null, f.inputStream())
        else WebResourceResponse("text/plain", null, 404, "Not found", emptyMap(), "".byteInputStream())
    }

    private fun pick(kind: String) {
        ownPhoto = false
        when (kind) {
            "avatar_me" -> { ownPhoto = true; one.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
            "avatar", "wallpaper" -> one.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
            "photo" -> photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
            "file" -> documents.launch(arrayOf("*/*"))
            "audio" -> documents.launch(arrayOf("audio/*"))
            "camera", "video" -> ask(listOf(Manifest.permission.CAMERA)) { ok ->
                if (!ok) return@ask js("fromEngine({t:'toast',text:'Allow the camera first'})")
                val f = File(File(cacheDir, "shared").apply { mkdirs() }, if (kind == "video") "Video ${System.currentTimeMillis()}.mp4" else "Photo ${System.currentTimeMillis()}.jpg")
                shot = FileProvider.getUriForFile(this, "$packageName.files", f).also { if (kind == "video") film.launch(it) else camera.launch(it) }
            }
        }
    }

    private fun take(uris: List<Uri>) {
        val chat = wallFor
        wallFor = null
        if (uris.isEmpty()) return js("window.fromEngine&&fromEngine({t:'unpicked'})")
        if (chat != null) { // a picture of my own behind one chat; the others in it see it too
            work.execute {
                try {
                    val p = engine!!.files.import(uris.first())
                    val jpg = engine!!.files.wallpaper(p.file)
                    p.file.delete()
                    engine!!.files.setWall(chat, "", jpg!!)
                    engine!!.shareWall(chat, "", jpg)
                    val to = engine!!.files.wall(chat, "jpg")
                    runOnUiThread { if (!isDestroyed) js("window.fromEngine&&fromEngine(${obj("t" to "wallpaper", "chat" to chat, "v" to to.lastModified())})") }
                } catch (x: Exception) {
                    Log.w("buzz", "could not use that picture", x)
                    runOnUiThread { if (!isDestroyed) js("window.fromEngine&&fromEngine({t:'toast',text:'That photo could not be used'})") }
                }
            }
            return
        }
        // My own profile photo is finished here, not in the page: Android may reload the page while the gallery is open.
        if (ownPhoto) {
            ownPhoto = false
            fun say(t: String) = runOnUiThread { if (!isDestroyed) js("window.fromEngine&&fromEngine(${obj("t" to "toast", "text" to t)})") }
            say("Saving your photo...")
            work.execute {
                try {
                    val e = engine!!
                    val p = e.files.import(uris.first())
                    e.offer(p)
                    e.command(obj("c" to "set_photo", "token" to p.token)) { r ->
                        say(if (r.optBoolean("ok")) "New photo saved" else when (r.optString("error")) { "offline" -> "You are offline. Try again."; "bad_photo" -> "That photo could not be used"; else -> "The photo was not saved. Try again." })
                    }
                } catch (x: Exception) { Log.w("buzz", "could not read the photo", x); say("That photo could not be read") }
            }
            return
        }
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
        if (i.data?.scheme == "buzzchat") {
            val p = getSharedPreferences("google", Context.MODE_PRIVATE)
            val fresh = System.currentTimeMillis() - p.getLong("at", 0) < 15 * 60_000
            val mine = fresh && p.getString("state", null)?.let { it == i.getStringExtra("state") } == true
            p.edit().clear().apply()
            if (!mine) return // another app, or an old page: nobody else can put a Google account into this one
            goto = obj("t" to "google", "token" to i.getStringExtra("token"))
        } else if (i.action == Intent.ACTION_SEND || i.action == Intent.ACTION_SEND_MULTIPLE) {
            @Suppress("DEPRECATION")
            val files = if (i.action == Intent.ACTION_SEND) listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)) else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            i.action = Intent.ACTION_MAIN // once is enough
            // music apps send styled text, sometimes together with a picture of the cover: a song link always comes first
            val clip = i.clipData?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).text } }.orEmpty()
            val text = (listOfNotNull(i.getCharSequenceExtra(Intent.EXTRA_TEXT)) + clip).map { it.toString() }.let { l -> l.firstOrNull { Songs.link(it) } ?: l.firstOrNull() }.orEmpty().take(4000)
            if (files.isEmpty() || Songs.link(text)) goto = obj("t" to "shared", "text" to text.ifBlank { return })
            else return receive(files.take(20))
        } else if (i.getStringExtra("tab") != null) goto = obj("t" to "tab", "tab" to i.getStringExtra("tab"))
        else goto = obj("t" to "goto", "chat" to (i.getStringExtra("chat") ?: return), "accept" to i.getBooleanExtra("accept", false))
        js("window.fromEngine&&fromEngine({t:'intent'})") // a page that is still loading asks for it itself
    }
    @Volatile private var goto: JSONObject? = null

    /** Files another app shared into Buzz. They wait here until the person picks who gets them. */
    private fun receive(uris: List<Uri>) = work.execute {
        val list = JSONArray()
        for (u in uris) try {
            if (u.scheme != "content") continue // a path could point into this app's own files
            val p = engine!!.files.import(u)
            engine!!.offer(p)
            list.put(obj("token" to p.token, "name" to p.name, "size" to p.file.length(), "mime" to p.mime))
        } catch (x: Exception) { Log.w("buzz", "could not read a shared file", x) }
        if (list.length() == 0) return@execute
        goto = obj("t" to "shared", "list" to list)
        runOnUiThread { if (!isDestroyed) js("window.fromEngine&&fromEngine({t:'intent'})") }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); if (::web.isInitialized) route(intent) }
    override fun onStart() {
        super.onStart()
        if (::web.isInitialized && (cover != null || needsUnlock())) { if (!asking) lockScreen() } else engine?.visible = true
        leftAt = 0
    }
    override fun onStop() {
        super.onStop()
        if (!asking && unlocked) leftAt = android.os.SystemClock.elapsedRealtime()
        engine?.visible = false
    }
    override fun onDestroy() {
        super.onDestroy()
        if (::web.isInitialized) { App.of(this).onNewEngine = null; App.of(this).brain.tell = null; cast?.stop(); CallService.stop(this); engine?.screen = null; web.destroy() }
        work.shutdown()
    }

    private companion object {
        const val HOST = "appassets.androidplatform.net"
        val SONG_HOSTS = listOf("spotify.com", "spotifycdn.com", "scdn.co", "audio-ssl.itunes.apple.com", "mzstatic.com", "artwork.anghcdn.co")
        var unlocked = false // kept while the app's process lives, so turning the phone does not ask again
        var leftAt = 0L
        var drawnAgainAt = 0L // when the page was last rebuilt after Android stopped it
        private val wallName = Regex("[\\w-]{1,64}")
        var wallFor: String? = null // the gallery was opened for this chat's wallpaper
        var ownPhoto = false // the gallery was opened to change my profile photo
    }
}
