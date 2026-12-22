package app.kemo.mesh

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val engine: MeshEngine by lazy { MeshEngine.get(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        MeshService.start(this)
        handleIntent(intent)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                App()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(i: Intent?) {
        val peer = i?.getStringExtra("peer")
        if (peer != null) engine.openRequest.value = peer
    }

    override fun onStart() {
        super.onStart()
        engine.appVisible = true
    }

    override fun onStop() {
        super.onStop()
        engine.appVisible = false
    }
}

private val White70 = Color.White.copy(alpha = 0.7f)
private val Danger = Color(0xFFFF8A80)
private val Link = Color(0xFF80D8FF)

@Composable
fun App() {
    val ctx = LocalContext.current
    val vm = remember { MeshEngine.get(ctx) }
    val username by vm.username.collectAsState()
    val notice by vm.notice.collectAsState()
    val openReq by vm.openRequest.collectAsState()
    var current by remember { mutableStateOf<String?>(null) }
    var tab by remember { mutableStateOf(0) }
    val notifPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }

    BackHandler(enabled = current != null) { current = null }
    LaunchedEffect(current) { vm.setOpenChat(current) }
    LaunchedEffect(openReq) {
        val r = openReq
        if (r != null) {
            current = r
            vm.openRequest.value = null
        }
    }
    LaunchedEffect(username) {
        if (username.isNotEmpty() && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(3000)
            vm.clearNotice()
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF1B1464), Color(0xFF3B1E8C), Color(0xFF0E6BA8))
                )
            )
    ) {
        Box(
            Modifier
                .offset(x = (-60).dp, y = 90.dp)
                .size(240.dp)
                .clip(CircleShape)
                .background(Color(0x5500E5FF))
        )
        Box(
            Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 60.dp, y = (-140).dp)
                .size(260.dp)
                .clip(CircleShape)
                .background(Color(0x55FF4081))
        )

        Column(
            Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
        ) {
            val c = current
            if (username.isEmpty()) {
                SetupScreen(vm)
            } else if (c != null) {
                ChatScreen(vm, c) { current = null }
            } else {
                Box(Modifier.weight(1f)) {
                    when (tab) {
                        0 -> ChatsScreen(vm) { current = it }
                        1 -> FriendsScreen(vm) { current = it }
                        else -> MeScreen(vm)
                    }
                }
                BottomBar(tab) { tab = it }
            }
        }

        val n = notice
        if (n != null) {
            Box(
                Modifier
                    .align(Alignment.TopCenter)
                    .statusBarsPadding()
                    .padding(top = 8.dp, start = 16.dp, end = 16.dp)
            ) {
                Glass { Text(n, color = Color.White, fontSize = 14.sp) }
            }
        }
    }
}

@Composable
fun Glass(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val shape = RoundedCornerShape(22.dp)
    Box(
        modifier = modifier
            .clip(shape)
            .background(Color.White.copy(alpha = 0.14f))
            .border(1.dp, Color.White.copy(alpha = 0.28f), shape)
            .padding(14.dp),
        content = content
    )
}

@Composable
fun glassFieldColors() = TextFieldDefaults.colors(
    focusedContainerColor = Color.Transparent,
    unfocusedContainerColor = Color.Transparent,
    focusedIndicatorColor = Color.Transparent,
    unfocusedIndicatorColor = Color.Transparent,
    focusedTextColor = Color.White,
    unfocusedTextColor = Color.White,
    cursorColor = Color.White,
    focusedPlaceholderColor = Color.White.copy(alpha = 0.6f),
    unfocusedPlaceholderColor = Color.White.copy(alpha = 0.6f),
    focusedLabelColor = Color.White.copy(alpha = 0.8f),
    unfocusedLabelColor = Color.White.copy(alpha = 0.8f)
)

@Composable
fun Avatar(name: String) {
    Box(
        Modifier
            .size(44.dp)
            .clip(CircleShape)
            .background(Color.White.copy(alpha = 0.2f)),
        contentAlignment = Alignment.Center
    ) {
        Text(
            name.trim().take(1).uppercase(),
            color = Color.White,
            fontSize = 18.sp,
            fontWeight = FontWeight.Bold
        )
    }
}

@Composable
fun StatusDot(on: Boolean) {
    Box(
        Modifier
            .size(10.dp)
            .clip(CircleShape)
            .background(if (on) Color(0xFF4ADE80) else Color.White.copy(alpha = 0.35f))
    )
}

@Composable
fun BottomBar(selected: Int, onSelect: (Int) -> Unit) {
    val shape = RoundedCornerShape(30.dp)
    Row(
        Modifier
            .padding(horizontal = 24.dp, vertical = 10.dp)
            .fillMaxWidth()
            .clip(shape)
            .background(Color.White.copy(alpha = 0.16f))
            .border(1.dp, Color.White.copy(alpha = 0.3f), shape)
            .padding(6.dp),
        horizontalArrangement = Arrangement.SpaceEvenly
    ) {
        val items = listOf("💬" to "الشات", "👥" to "الأصدقاء", "👤" to "أنا")
        items.forEachIndexed { i, item ->
            val on = i == selected
            Column(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(24.dp))
                    .background(if (on) Color.White.copy(alpha = 0.22f) else Color.Transparent)
                    .clickable { onSelect(i) }
                    .padding(vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(item.first, fontSize = 20.sp)
                Text(item.second, color = Color.White, fontSize = 11.sp)
            }
        }
    }
}

fun preview(m: Msg): String = when (m.kind) {
    "image" -> "📷 صورة"
    "voice" -> "🎤 رسالة صوتية"
    "file" -> "📎 " + m.text
    else -> m.text
}

fun relayText(s: String): String = when {
    s == "off" -> "الأونلاين مقفول. اكتب عنوان السيرفر"
    s == "connecting" -> "بيتصل بالسيرفر..."
    s == "online" -> "متصل بالسيرفر ✓"
    s == "error:username_taken" -> "اليوزر ده محجوز على السيرفر. غيّره"
    s == "error:bad_username" -> "اليوزر مش مقبول"
    s == "error:kicked" -> "الحساب اتفتح من جهاز تاني"
    s == "error:bad_url" -> "عنوان السيرفر مش صح"
    s.startsWith("error:") -> "مش قادر يتصل: " + s.removePrefix("error:").take(60)
    else -> s
}

fun suggestUsername(email: String): String {
    val base = email.substringBefore('@').lowercase()
        .filter { (it in 'a'..'z') || (it in '0'..'9') || it == '_' || it == '.' }
    return base.padEnd(3, '0').take(20)
}

// ---------------- setup ----------------

@Composable
fun SetupScreen(vm: MeshEngine) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(vm.myName.value) }
    var user by remember { mutableStateOf("") }
    var server by remember { mutableStateOf(vm.serverUrl.value) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("أهلاً بيك في Kemo Mesh", color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(20.dp))

        if (GoogleAuth.enabled) {
            Glass(
                Modifier
                    .fillMaxWidth()
                    .clickable {
                        scope.launch {
                            try {
                                val act = ctx as? Activity
                                val r = if (act != null) GoogleAuth.signIn(act) else null
                                if (r != null) {
                                    vm.setGoogle(r.idToken, r.email)
                                    if (r.name.isNotBlank()) name = r.name
                                    user = suggestUsername(r.email)
                                } else {
                                    vm.toast("تسجيل جوجل لم يكتمل")
                                }
                            } catch (e: Exception) {
                                vm.toast("فشل تسجيل جوجل. تأكد من إعدادات جوجل")
                            }
                        }
                    }
            ) {
                Text(
                    "G  سجّل بحساب جوجل",
                    color = Color.White,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
            Spacer(Modifier.height(10.dp))
        }

        Glass(Modifier.fillMaxWidth()) {
            TextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("اسمك") },
                singleLine = true,
                colors = glassFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }
        Spacer(Modifier.height(10.dp))
        Glass(Modifier.fillMaxWidth()) {
            TextField(
                value = user,
                onValueChange = {
                    user = it.lowercase()
                    error = null
                },
                label = { Text("اسم المستخدم (إنجليزي)") },
                placeholder = { Text("kareem_01") },
                singleLine = true,
                colors = glassFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }
        Spacer(Modifier.height(10.dp))
        Glass(Modifier.fillMaxWidth()) {
            TextField(
                value = server,
                onValueChange = { server = it },
                label = { Text("عنوان السيرفر (اختياري)") },
                placeholder = { Text("your-app.onrender.com") },
                singleLine = true,
                colors = glassFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }
        val e = error
        if (e != null) {
            Spacer(Modifier.height(8.dp))
            Text(e, color = Danger, fontSize = 13.sp)
        }
        Spacer(Modifier.height(16.dp))
        Glass(
            Modifier
                .fillMaxWidth()
                .clickable {
                    if (vm.setProfile(name, user)) {
                        vm.setServer(server)
                    } else {
                        error = "اسم المستخدم من 3 لـ 20 حرف: حروف إنجليزي وأرقام و _ و ."
                    }
                }
        ) {
            Text(
                "ابدأ",
                color = Color.White,
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth()
            )
        }
    }
}

// ---------------- tabs ----------------

@Composable
fun ChatsScreen(vm: MeshEngine, onOpen: (String) -> Unit) {
    val contacts by vm.contacts.collectAsState()
    val online by vm.online.collectAsState()
    val all by vm.messages.collectAsState()
    val unread by vm.unread.collectAsState()

    val list = contacts.values
        .filter { it.friend || it.id in online || !all[it.id].isNullOrEmpty() }
        .sortedWith(
            compareByDescending<Contact> { all[it.id]?.lastOrNull()?.time ?: 0L }
                .thenByDescending { it.id in online }
                .thenBy { it.name }
        )

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("الشات", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(12.dp))
        if (list.isEmpty()) {
            Glass(Modifier.fillMaxWidth()) {
                Text(
                    "مفيش محادثات لسه. افتح التطبيق على موبايل تاني على نفس الواي فاي، أو ضيف صاحبك بالـ @username من تاب الأصدقاء.",
                    color = Color.White
                )
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(list, key = { it.id }) { p ->
                    val last = all[p.id]?.lastOrNull()
                    val n = unread[p.id] ?: 0
                    Glass(Modifier.fillMaxWidth().clickable { onOpen(p.id) }) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Avatar(p.name)
                            Spacer(Modifier.size(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(p.name, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                                val sub = if (last != null) preview(last)
                                else if (p.username.isNotEmpty()) "@" + p.username else ""
                                Text(sub, color = White70, fontSize = 13.sp, maxLines = 1)
                            }
                            if (n > 0) {
                                Box(
                                    Modifier
                                        .padding(end = 8.dp)
                                        .clip(CircleShape)
                                        .background(Color(0xFFFF4081))
                                        .padding(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text(n.toString(), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            StatusDot(p.id in online)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun FriendsScreen(vm: MeshEngine, onOpen: (String) -> Unit) {
    val contacts by vm.contacts.collectAsState()
    val online by vm.online.collectAsState()
    val relayState by vm.relayState.collectAsState()
    var input by remember { mutableStateOf("") }
    val friends = contacts.values.filter { it.friend }
    val nearby = contacts.values.filter { it.id in online && !it.friend }

    LazyColumn(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        item {
            Text("الأصدقاء", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        }
        item {
            Glass(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextField(
                        value = input,
                        onValueChange = { input = it },
                        placeholder = { Text("@username") },
                        singleLine = true,
                        colors = glassFieldColors(),
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        "إضافة",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .clickable {
                                vm.addFriendByUsername(input)
                                input = ""
                            }
                            .padding(10.dp)
                    )
                }
            }
        }
        item { Text(relayText(relayState), color = White70, fontSize = 12.sp) }
        item { Text("أصدقائي", color = White70, fontSize = 15.sp) }
        if (friends.isEmpty()) {
            item {
                Glass(Modifier.fillMaxWidth()) {
                    Text("لسه مفيش أصدقاء. اكتب اسم المستخدم فوق أو اضغط إضافة على حد قريب.", color = Color.White)
                }
            }
        }
        items(friends, key = { "f" + it.id }) { p ->
            Glass(Modifier.fillMaxWidth().clickable { onOpen(p.id) }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Avatar(p.name)
                    Spacer(Modifier.size(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.name, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text("@" + p.username, color = White70, fontSize = 13.sp)
                    }
                    StatusDot(p.id in online)
                    Text(
                        "✕",
                        color = White70,
                        modifier = Modifier.clickable { vm.removeFriend(p.id) }.padding(start = 14.dp, end = 4.dp)
                    )
                }
            }
        }
        item { Text("قريبين منك", color = White70, fontSize = 15.sp) }
        if (nearby.isEmpty()) {
            item {
                Glass(Modifier.fillMaxWidth()) {
                    Text("مفيش حد قريب دلوقتي.", color = Color.White)
                }
            }
        }
        items(nearby, key = { "n" + it.id }) { p ->
            Glass(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Avatar(p.name)
                    Spacer(Modifier.size(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(p.name, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        Text(if (p.username.isNotEmpty()) "@" + p.username else "", color = White70, fontSize = 13.sp)
                    }
                    Text(
                        "إضافة",
                        color = Link,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.clickable { vm.addFriend(p) }.padding(8.dp)
                    )
                }
            }
        }
    }
}

@Composable
fun MeScreen(vm: MeshEngine) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val name by vm.myName.collectAsState()
    val user by vm.username.collectAsState()
    val server by vm.serverUrl.collectAsState()
    val relayState by vm.relayState.collectAsState()
    val gmail by vm.googleEmail.collectAsState()
    var uname by remember(user) { mutableStateOf(user) }
    var srv by remember(server) { mutableStateOf(server) }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text("أنا", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        Glass(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar(name)
                Spacer(Modifier.size(12.dp))
                Column {
                    Text(name, color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text("@" + user, color = White70, fontSize = 14.sp)
                    if (gmail.isNotEmpty()) Text(gmail, color = White70, fontSize = 12.sp)
                }
            }
        }
        Glass(Modifier.fillMaxWidth()) {
            TextField(
                value = name,
                onValueChange = { vm.setName(it) },
                label = { Text("غيّر اسمك") },
                singleLine = true,
                colors = glassFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
        }
        Glass(Modifier.fillMaxWidth()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextField(
                    value = uname,
                    onValueChange = { uname = it.lowercase() },
                    label = { Text("اسم المستخدم") },
                    singleLine = true,
                    colors = glassFieldColors(),
                    modifier = Modifier.weight(1f)
                )
                Text(
                    "حفظ",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .clickable {
                            if (vm.setProfile(name, uname)) vm.toast("اتحفظ")
                            else vm.toast("اليوزر من 3 لـ 20 حرف إنجليزي وأرقام و _ و .")
                        }
                        .padding(10.dp)
                )
            }
        }
        Glass(Modifier.fillMaxWidth()) {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextField(
                        value = srv,
                        onValueChange = { srv = it },
                        label = { Text("عنوان السيرفر") },
                        placeholder = { Text("your-app.onrender.com") },
                        singleLine = true,
                        colors = glassFieldColors(),
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        "اتصل",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.clickable { vm.setServer(srv) }.padding(10.dp)
                    )
                }
                Text(relayText(relayState), color = White70, fontSize = 13.sp, modifier = Modifier.padding(start = 16.dp))
            }
        }
        if (GoogleAuth.enabled) {
            Glass(
                Modifier
                    .fillMaxWidth()
                    .clickable {
                        scope.launch {
                            try {
                                val act = ctx as? Activity
                                val r = if (act != null) GoogleAuth.signIn(act) else null
                                if (r != null) {
                                    vm.setGoogle(r.idToken, r.email)
                                    vm.toast("اتربط بجوجل: " + r.email)
                                }
                            } catch (e: Exception) {
                                vm.toast("فشل تسجيل جوجل")
                            }
                        }
                    }
            ) {
                Text(
                    if (gmail.isEmpty()) "G  اربط حساب جوجل" else "G  أعد الربط بجوجل",
                    color = Color.White,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
        Glass(
            Modifier
                .fillMaxWidth()
                .clickable {
                    try {
                        ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    } catch (e: Exception) {
                        vm.toast("افتح إعدادات البطارية واسمح للتطبيق يشتغل في الخلفية")
                    }
                }
        ) {
            Column {
                Text("اسمح بالعمل في الخلفية", color = Color.White, fontWeight = FontWeight.Bold)
                Text(
                    "عشان الرسايل توصلك والتطبيق مقفول. اختار Kemo Mesh وخليه بدون قيود بطارية.",
                    color = White70,
                    fontSize = 12.sp
                )
            }
        }
        Glass(Modifier.fillMaxWidth()) {
            Column {
                Text("🔒 التشفير شغال (end-to-end)", color = Color.White, fontSize = 14.sp)
                Spacer(Modifier.height(4.dp))
                Text(
                    "كل رسالة وملف وفويس بيتشفروا على موبايلك وما بيتفكوش غير عند اللي بتبعتله. السيرفر مش بيشوف المحتوى.",
                    color = White70,
                    fontSize = 12.sp
                )
                Spacer(Modifier.height(4.dp))
                Text("كود جهازك: " + vm.myId.take(8), color = White70, fontSize = 12.sp)
            }
        }
    }
}

// ---------------- chat ----------------

@Composable
fun rememberBitmap(path: String?): ImageBitmap? = remember(path) {
    if (path == null) {
        null
    } else {
        try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(path, bounds)
            var sample = 1
            while (bounds.outWidth / sample > 1000) sample *= 2
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            BitmapFactory.decodeFile(path, opts)?.asImageBitmap()
        } catch (e: Exception) {
            null
        }
    }
}

@Composable
fun ChatScreen(vm: MeshEngine, peerId: String, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val all by vm.messages.collectAsState()
    val contacts by vm.contacts.collectAsState()
    val online by vm.online.collectAsState()
    val playing by vm.playing.collectAsState()
    val pending by vm.pending.collectAsState()
    val list = all[peerId].orEmpty()
    val person = contacts[peerId]

    var text by remember { mutableStateOf("") }
    var recording by remember { mutableStateOf(false) }
    var secs by remember { mutableStateOf(0) }
    var showSafety by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    val pickImage = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) vm.sendUri(peerId, uri, "image")
    }
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) vm.sendUri(peerId, uri, "file")
    }
    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            recording = vm.startRecording()
        } else {
            vm.toast("محتاج إذن المايك عشان الفويس")
        }
    }

    LaunchedEffect(list.size) {
        if (list.isNotEmpty()) listState.animateScrollToItem(list.size - 1)
    }
    LaunchedEffect(recording) {
        secs = 0
        while (recording) {
            delay(1000)
            secs += 1
        }
    }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().padding(12.dp)) {
            Glass(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "←",
                        color = Color.White,
                        fontSize = 24.sp,
                        modifier = Modifier.clickable { onBack() }.padding(end = 14.dp)
                    )
                    Column(Modifier.weight(1f)) {
                        Text(
                            person?.name ?: "؟",
                            color = Color.White,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            if (peerId in online) "متصل" else "مش متصل. الرسايل هتتبعت لما يظهر",
                            color = White70,
                            fontSize = 12.sp
                        )
                    }
                    Text(
                        "🔒",
                        fontSize = 22.sp,
                        modifier = Modifier.clickable { showSafety = true }.padding(6.dp)
                    )
                }
            }

            LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                state = listState,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(list, key = { it.id }) { m -> Bubble(m, playing, m.id in pending, vm, peerId) }
            }

            Glass(Modifier.fillMaxWidth()) {
                if (recording) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "✖",
                            color = Color.White,
                            fontSize = 20.sp,
                            modifier = Modifier
                                .clickable {
                                    vm.stopRecording(false, peerId)
                                    recording = false
                                }
                                .padding(8.dp)
                        )
                        Text(
                            "● " + (secs / 60) + ":" + (secs % 60).toString().padStart(2, '0'),
                            color = Danger,
                            fontSize = 16.sp,
                            modifier = Modifier.weight(1f).padding(horizontal = 8.dp)
                        )
                        Text(
                            "إرسال ➤",
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .clickable {
                                    vm.stopRecording(true, peerId)
                                    recording = false
                                }
                                .padding(8.dp)
                        )
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "📎",
                            fontSize = 22.sp,
                            modifier = Modifier.clickable { pickFile.launch("*/*") }.padding(6.dp)
                        )
                        Text(
                            "🖼️",
                            fontSize = 22.sp,
                            modifier = Modifier.clickable { pickImage.launch("image/*") }.padding(6.dp)
                        )
                        TextField(
                            value = text,
                            onValueChange = { text = it },
                            placeholder = { Text("اكتب رسالة") },
                            colors = glassFieldColors(),
                            modifier = Modifier.weight(1f)
                        )
                        if (text.isBlank()) {
                            Text(
                                "🎤",
                                fontSize = 22.sp,
                                modifier = Modifier
                                    .clickable {
                                        val ok = ContextCompat.checkSelfPermission(
                                            ctx, Manifest.permission.RECORD_AUDIO
                                        ) == PackageManager.PERMISSION_GRANTED
                                        if (ok) {
                                            recording = vm.startRecording()
                                        } else {
                                            micPerm.launch(Manifest.permission.RECORD_AUDIO)
                                        }
                                    }
                                    .padding(6.dp)
                            )
                        } else {
                            Text(
                                "➤",
                                color = Color.White,
                                fontSize = 22.sp,
                                modifier = Modifier
                                    .clickable {
                                        vm.sendText(peerId, text)
                                        text = ""
                                    }
                                    .padding(6.dp)
                            )
                        }
                    }
                }
            }
        }

        if (showSafety) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color(0xB3000000))
                    .clickable { showSafety = false },
                contentAlignment = Alignment.Center
            ) {
                Glass(Modifier.padding(24.dp)) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("🔒 رقم الأمان", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            vm.safetyNumber(peerId) ?: "؟",
                            color = Color.White,
                            fontSize = 20.sp,
                            textAlign = TextAlign.Center
                        )
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "قارن الأرقام دي مع صاحبك (صوتياً أو وش لوش). لو متطابقة يبقى محدش بينكم. لو مختلفة، متثقش في المحادثة.",
                            color = White70,
                            fontSize = 12.sp,
                            textAlign = TextAlign.Center
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun Bubble(m: Msg, playing: String?, isPending: Boolean, vm: MeshEngine, peerId: String) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (m.mine) Arrangement.End else Arrangement.Start
    ) {
        Column(
            Modifier
                .widthIn(max = 280.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(if (m.mine) Color(0x6600E5FF) else Color.White.copy(alpha = 0.16f))
                .padding(horizontal = 12.dp, vertical = 9.dp)
        ) {
            when (m.kind) {
                "image" -> {
                    val bmp = rememberBitmap(m.path)
                    if (bmp != null) {
                        Image(
                            bitmap = bmp,
                            contentDescription = null,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .widthIn(max = 240.dp)
                                .clip(RoundedCornerShape(12.dp))
                        )
                    } else {
                        Text("🖼️ " + m.text, color = Color.White)
                    }
                }
                "voice" -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            if (playing == m.path) "⏹" else "▶",
                            color = Color.White,
                            fontSize = 24.sp,
                            modifier = Modifier
                                .clickable { m.path?.let { vm.togglePlay(it) } }
                                .padding(end = 10.dp)
                        )
                        Text(
                            "رسالة صوتية · " + Media.sizeText(m.size),
                            color = Color.White,
                            fontSize = 14.sp
                        )
                    }
                }
                "file" -> {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("📄", fontSize = 26.sp)
                        Spacer(Modifier.size(10.dp))
                        Column {
                            Text(m.text, color = Color.White, fontSize = 14.sp, maxLines = 2)
                            Text(Media.sizeText(m.size), color = White70, fontSize = 12.sp)
                        }
                    }
                }
                else -> Text(m.text, color = Color.White)
            }
            if (!m.mine && m.path != null && m.kind != "voice") {
                Text(
                    "حفظ في التنزيلات",
                    color = Link,
                    fontSize = 13.sp,
                    modifier = Modifier.clickable { vm.saveToDownloads(m) }.padding(top = 6.dp)
                )
            }
            if (m.failed) {
                if (m.mine && m.path != null) {
                    Text(
                        "فشل الإرسال. اضغط للمحاولة تاني",
                        color = Danger,
                        fontSize = 12.sp,
                        modifier = Modifier.clickable { vm.retry(peerId, m) }.padding(top = 4.dp)
                    )
                } else {
                    Text("فشل الإرسال", color = Danger, fontSize = 12.sp)
                }
            } else if (m.mine && m.progress < 1f) {
                Text("جاري الإرسال " + (m.progress * 100).toInt() + "%", color = White70, fontSize = 12.sp)
            } else if (m.mine && m.kind == "text") {
                Text(if (isPending) "⏳ في الانتظار" else "✓", color = White70, fontSize = 11.sp)
            }
        }
    }
}
