package app.skynet.phone

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/**
 * The browser of the agent: a page of its own behind the interface, without any bridge into the app. The interface tells it where to go
 * and what to run there (mobile/web/phone/hands.js, eyes.js); the person sees it when they have to sign in, pay or pass a check themselves.
 */
class Walker(private val home: MainActivity, private val room: FrameLayout) {
    private val main = Handler(Looper.getMainLooper())
    private var web: WebView? = null
    private var frame: LinearLayout? = null
    private var bar: View? = null
    private var title: TextView? = null
    private var loading = false
    private var trouble: String? = null
    private var waits: ((JSONObject) -> Unit)? = null
    private var shown: (() -> Unit)? = null
    private var touched = 0L

    val open get() = shown != null

    /** Opens an address; `then` hears {url, title} or {error} when the page has settled, at the latest after [MOST]. */
    fun go(url: String, then: (JSONObject) -> Unit) {
        if (!url.startsWith("https://")) return then(JSONObject().put("error", "Лише захищені адреси https"))
        val w = web ?: make()
        trouble = null; loading = true
        w.loadUrl(url)
        settle(then)
    }

    /** Waits until nothing loads and the page had a moment to draw itself. */
    fun settle(then: (JSONObject) -> Unit) {
        waits?.invoke(JSONObject().put("error", "Почалась інша дія"))
        waits = then
        val from = now(); touched = from
        fun look() {
            if (waits !== then) return
            val w = web ?: return end(JSONObject().put("error", "Сторінку закрито"))
            val t = now()
            if (trouble != null) end(JSONObject().put("error", trouble))
            else if ((!loading && t - touched > CALM) || t - from > MOST) end(JSONObject().put("url", w.url).put("title", w.title))
            else main.postDelayed(::look, 120)
        }
        main.postDelayed(::look, 250)
    }

    fun run(js: String, then: (String?) -> Unit) {
        val w = web ?: return then(null)
        // the answer is JSON of a string that itself is JSON
        w.evaluateJavascript(js) { r -> then(if (r == null || r == "null") null else org.json.JSONTokener(r).nextValue().toString()) }
    }

    /** The upper part of the page as a small picture. */
    fun shot(then: (Bitmap?) -> Unit) {
        val w = web
        if (w == null || w.width == 0 || w.height == 0) return then(null)
        val k = 480f / w.width
        val out = Bitmap.createBitmap(480, (w.height * k).toInt().coerceIn(1, 560), Bitmap.Config.ARGB_8888)
        val c = Canvas(out).apply { drawColor(Color.WHITE); scale(k, k); translate(-w.scrollX.toFloat(), -w.scrollY.toFloat()) }
        try { w.draw(c); then(out) } catch (_: RuntimeException) { out.recycle(); then(null) }
    }

    fun show(why: String, done: () -> Unit) {
        if (web == null) return done()
        shown?.invoke(); shown = done
        title?.text = why
        bar?.visibility = View.VISIBLE
        frame?.bringToFront()
        home.dress()
    }

    fun hide() {
        val done = shown ?: return
        shown = null
        bar?.visibility = View.GONE
        frame?.let { room.removeView(it); room.addView(it, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
        home.dress()
        done()
    }

    /** true: the page had somewhere to go back to, or was hidden. */
    fun back(): Boolean {
        if (!open) return false
        if (web?.canGoBack() == true) web?.goBack() else hide()
        return true
    }

    fun inset(top: Int, bottom: Int) { frame?.setPadding(0, if (open) top else 0, 0, if (open) bottom else 0) }

    fun close() {
        hide()
        end(JSONObject().put("error", "Сторінку закрито"))
        frame?.let(room::removeView); web?.destroy()
        web = null; frame = null; bar = null; title = null
    }

    private fun end(what: JSONObject) { val w = waits; waits = null; w?.invoke(what) }
    private fun now() = android.os.SystemClock.elapsedRealtime()

    @SuppressLint("SetJavaScriptEnabled")
    private fun make(): WebView {
        val one = home.resources.displayMetrics.density
        val w = WebView(home).apply {
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                setGeolocationEnabled(false)
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false) // what asks for a new window opens in the same one
                builtInZoomControls = true
                displayZoomControls = false
            }
            webChromeClient = WebChromeClient() // the camera, the microphone and files are refused by default
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, ask: WebResourceRequest): Boolean = !fine(ask.url)
                override fun onPageStarted(view: WebView, url: String?, icon: android.graphics.Bitmap?) { loading = true; touched = now() }
                override fun onPageFinished(view: WebView, url: String?) { loading = false; touched = now() }
                override fun onReceivedError(view: WebView, ask: WebResourceRequest, e: WebResourceError) { if (ask.isForMainFrame) trouble = "Сайт не відкрився: ${e.description}" }
                override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, e: SslError) { handler.cancel(); trouble = "Сайт має несправний захист, тому я його не відкриваю" }
                override fun onRenderProcessGone(view: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean { if (view == web) close(); return true }
            }
        }
        title = TextView(home).apply { textSize = 15f; setTextColor(home.getColor(R.color.ink)); typeface = home.resources.getFont(R.font.onest); maxLines = 2 }
        val ready = TextView(home).apply {
            text = home.getString(R.string.ready); textSize = 15f; typeface = home.resources.getFont(R.font.onest); gravity = Gravity.CENTER
            setTextColor(home.getColor(R.color.night)); setBackgroundResource(R.drawable.pill); minHeight = (44 * one).toInt(); setPadding((20 * one).toInt(), 0, (20 * one).toInt(), 0)
            setOnClickListener { hide() }
        }
        bar = LinearLayout(home).apply {
            gravity = Gravity.CENTER_VERTICAL; visibility = View.GONE; setPadding((16 * one).toInt(), (8 * one).toInt(), (12 * one).toInt(), (8 * one).toInt())
            addView(title, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { marginEnd = (12 * one).toInt() })
            addView(ready)
        }
        frame = LinearLayout(home).apply {
            orientation = LinearLayout.VERTICAL; setBackgroundColor(home.getColor(R.color.night))
            addView(bar, MATCH_PARENT, WRAP_CONTENT)
            addView(w, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        room.addView(frame, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) // behind the interface, but of full size: the page draws itself as usual
        web = w
        return w
    }

    companion object {
        private const val CALM = 700L
        private const val MOST = 20_000L
        /** Only the web: a page may not start other apps from here. */
        fun fine(url: Uri) = url.scheme == "https" || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data"
    }
}
