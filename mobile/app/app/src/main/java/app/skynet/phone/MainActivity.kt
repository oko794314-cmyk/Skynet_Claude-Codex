package app.skynet.phone

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.GeolocationPermissions
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

/** One window with the interface from the desktop app. Everything a page cannot do by itself goes through [Bridge]. */
class MainActivity : FragmentActivity() {
    private lateinit var web: WebView
    private lateinit var bridge: Bridge
    private lateinit var room: FrameLayout
    val walker by lazy { Walker(this, room) }
    private var safe = floatArrayOf(0f, 0f)
    private var keyboard = false
    private var bar = 0 to 0
    private var picked: ValueCallback<Array<Uri>>? = null
    private val allowed = ArrayDeque<(Boolean) -> Unit>()
    private var scanned: ((String?) -> Unit)? = null

    private val picker = registerForActivityResult(StartActivityForResult()) { r ->
        val clip = r.data?.clipData
        val files = if (clip != null) List(clip.itemCount) { clip.getItemAt(it).uri } else listOfNotNull(r.data?.data)
        // only what a picker hands over: a file of this app itself must not get into the page
        picked?.onReceiveValue(files.filter { it.scheme == "content" && it.authority?.startsWith(packageName) != true }.toTypedArray())
        picked = null
    }
    private val permission = registerForActivityResult(RequestPermission()) { yes ->
        allowed.removeFirstOrNull()?.invoke(yes)
        askNext()
    }
    private val scanner = registerForActivityResult(ScanContract()) { r -> scanned?.invoke(r.contents); scanned = null }
    private val questions = ArrayDeque<String>()

    override fun onCreate(state: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(state)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            setContentView(sorry(R.string.old_webview))
            return
        }
        open()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (!walker.back() && !bridge.tell("back")) moveTaskToBack(true) }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open() {
        val site = Site(assets)
        web = WebView(this).apply {
            setBackgroundColor(getColor(R.color.night))
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false // a chosen file is read through its own permission, not through this
                mediaPlaybackRequiresUserGesture = false
                textZoom = 100
                setSupportZoom(false)
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, ask: WebResourceRequest): WebResourceResponse? = site.answer(ask.url)
                override fun shouldOverrideUrlLoading(view: WebView, ask: WebResourceRequest): Boolean {
                    if (site.owns(ask.url)) return false
                    if (ask.isForMainFrame && ask.hasGesture()) browse(ask.url.toString())
                    return true
                }
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // once in a while Android takes the page's memory away: open anew. Again and again means that it cannot work here
                    val now = SystemClock.elapsedRealtime()
                    if (now - fell < 60_000) { room.removeAllViews(); room.addView(sorry(R.string.broken_webview)) } else { fell = now; recreate() }
                    return true
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(view: WebView, result: ValueCallback<Array<Uri>>, how: FileChooserParams): Boolean {
                    picked?.onReceiveValue(null)
                    picked = result
                    val intent = how.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, how.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                    try { picker.launch(intent) } catch (_: ActivityNotFoundException) { picked = null; result.onReceiveValue(null) }
                    return true
                }
                override fun onGeolocationPermissionsShowPrompt(origin: String, then: GeolocationPermissions.Callback) {
                    if (!site.owns(origin.toUri())) return then.invoke(origin, false, false)
                    allow(Manifest.permission.ACCESS_COARSE_LOCATION) { yes -> then.invoke(origin, yes, false) } // only for the weather
                }
                override fun onPermissionRequest(ask: PermissionRequest) {
                    val sound = PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    if (!site.owns(ask.origin) || sound !in ask.resources) return ask.deny()
                    allow(Manifest.permission.RECORD_AUDIO) { yes -> if (yes) ask.grant(arrayOf(sound)) else ask.deny() }
                }
            }
        }
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        bridge = Bridge(this, web)
        WebViewCompat.addWebMessageListener(web, "skynetNative", setOf(Site.ORIGIN), bridge)
        room = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.night))
            addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        setContentView(room)
        ViewCompat.setOnApplyWindowInsetsListener(room) { _, all ->
            val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = all.getInsets(WindowInsetsCompat.Type.ime()).bottom
            keyboard = all.isVisible(WindowInsetsCompat.Type.ime()) && ime > 0
            room.setPadding(bars.left, 0, bars.right, if (keyboard) ime else 0)
            val one = resources.displayMetrics.density
            safe = floatArrayOf(bars.top / one, if (keyboard) 0f else bars.bottom / one)
            bar = bars.top to if (keyboard) 0 else bars.bottom
            dress()
            WindowInsetsCompat.CONSUMED
        }
        opened(intent)
        web.loadUrl("${Site.ORIGIN}/index.html")
    }

    private fun sorry(text: Int) = TextView(this).apply { setText(text); textSize = 18f; setPadding(64, 300, 64, 64) }

    /** Tells the page how much of the screen the system bars take, and whether the keyboard is open. */
    fun dress() {
        walker.inset(bar.first, bar.second)
        web.evaluateJavascript(
            "(d=>{if(!d)return;d.style.setProperty('--safe-top','${safe[0]}px');d.style.setProperty('--safe-low','${safe[1]}px');d.classList.toggle('ph-keys',$keyboard)})(document.documentElement)", null)
    }

    /** One question at a time: Android drops the second one asked while the first is on the screen. */
    fun allow(name: String, then: (Boolean) -> Unit) {
        if (ContextCompat.checkSelfPermission(this, name) == PackageManager.PERMISSION_GRANTED) return then(true)
        allowed += then
        questions += name
        if (questions.size == 1) permission.launch(name)
    }

    private fun askNext() {
        questions.removeFirstOrNull()
        questions.firstOrNull()?.let(permission::launch)
    }

    fun scan(then: (String?) -> Unit) {
        scanned?.invoke(null)
        scanned = then
        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt(getString(R.string.scan)).setBeepEnabled(false).setOrientationLocked(true).setCaptureActivity(ScanActivity::class.java))
    }

    fun browse(url: String): Boolean {
        val to = url.toUri()
        if (to.scheme != "https" && to.scheme != "http") return false
        return try { startActivity(Intent(Intent.ACTION_VIEW, to).addCategory(Intent.CATEGORY_BROWSABLE)); true } catch (_: ActivityNotFoundException) { false }
    }

    /** A tap on a reminder names the tab to show. Only this app's own notification can say it: names outside this list are dropped. */
    private fun opened(from: Intent?) {
        from?.getStringExtra("tab")?.takeIf { it in TABS }?.let { bridge.tell("open", it) }
        from?.removeExtra("tab")
        if (from?.getBooleanExtra("woke", false) == true) { from.removeExtra("woke"); woke() }
    }

    /** The phrase was heard. On a locked phone nothing of the person is shown and nothing is done before it is unlocked. */
    private fun woke() {
        val rest = WakeEar.said ?: return // another app only pretends
        WakeEar.said = null
        getSystemService(android.app.NotificationManager::class.java).cancel(12)
        if (!WakeEar.locked(this)) { bridge.tell("woke", rest); return }
        web.visibility = android.view.View.INVISIBLE
        setShowWhenLocked(true); setTurnScreenOn(true)
        fun done(yes: Boolean) { setShowWhenLocked(false); setTurnScreenOn(false); web.visibility = android.view.View.VISIBLE; if (yes) bridge.tell("woke", rest) else moveTaskToBack(true) }
        getSystemService(android.app.KeyguardManager::class.java).requestDismissKeyguard(this, object : android.app.KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = done(true)
            override fun onDismissCancelled() = done(false)
            override fun onDismissError() = done(!WakeEar.locked(this@MainActivity))
        })
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); if (::bridge.isInitialized) opened(intent) }
    override fun onStart() { super.onStart(); front = true; now = java.lang.ref.WeakReference(this); WakeEar.start(this); if (AlarmRing.on) startActivity(Intent(this, AlarmActivity::class.java)) }
    /** A reminder came while the app is on the screen: the page shows it. */
    fun ring(what: org.json.JSONObject) = ::bridge.isInitialized && bridge.tell("ring", what)
    override fun onStop() { front = false; super.onStop() }
    override fun onDestroy() {
        if (::bridge.isInitialized) { walker.close(); Busy.tell(this, ""); bridge.close(); web.destroy() }
        super.onDestroy()
    }

    companion object {
        /** While the app is on the screen it shows reminders itself. */
        @Volatile var front = false
        @Volatile var now: java.lang.ref.WeakReference<MainActivity>? = null
        private var fell = -60_000L
        private val TABS = setOf("home", "morning", "chat", "pc", "defense")
    }
}
