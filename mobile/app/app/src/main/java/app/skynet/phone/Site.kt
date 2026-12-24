package app.skynet.phone

import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.IOException

/** The interface lies inside the app and opens as a secure site, so that the page has encryption, storage and a microphone. */
class Site(private val assets: AssetManager) {
    fun owns(url: Uri) = url.scheme == "https" && url.host == HOST

    /** null: not ours, let the page go to the network. */
    fun answer(url: Uri): WebResourceResponse? {
        if (!owns(url)) return null
        val path = url.path.orEmpty().trimStart('/').ifEmpty { "index.html" }
        val type = TYPES[path.substringAfterLast('.', "")]
        val body = if (type == null || ".." in path) null else try { assets.open("www/$path") } catch (_: IOException) { null }
        val head = mapOf("Cache-Control" to "no-cache", "X-Content-Type-Options" to "nosniff")
        return if (body != null) WebResourceResponse(type, if (type!!.startsWith("text") || "json" in type || "svg" in type) "utf-8" else null, 200, "OK", head, body)
        else WebResourceResponse("text/plain", "utf-8", 404, "Not Found", head, ByteArrayInputStream(ByteArray(0)))
    }

    companion object {
        private const val HOST = "appassets.androidplatform.net" // kept by Google for this very purpose: nobody can own it
        const val ORIGIN = "https://$HOST"
        private val TYPES = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml", "webp" to "image/webp",
            "png" to "image/png", "jpg" to "image/jpeg", "woff2" to "font/woff2", "json" to "application/json", "txt" to "text/plain", "mp3" to "audio/mpeg", "wav" to "audio/wav")
    }
}
