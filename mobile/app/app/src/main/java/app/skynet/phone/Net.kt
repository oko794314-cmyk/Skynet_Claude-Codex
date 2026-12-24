package app.skynet.phone

import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/** Requests of the page that a page may not make itself. Only https, no following of redirects: a key goes where it was sent. */
class Net {
    private class Line(@Volatile var stopped: Boolean = false, @Volatile var open: HttpURLConnection? = null)
    private val lines = ConcurrentHashMap<Int, Line>()

    fun ask(m: JSONObject): JSONObject {
        val c = connect(m, 60_000)
        try {
            val status = c.responseCode
            return JSONObject().put("status", status).put("date", c.getHeaderField("Date")).put("body", c.body()?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty())
        } finally { c.disconnect() }
    }

    /** The answer piece by piece; for a refusal, its text. */
    fun stream(m: JSONObject, piece: (String) -> Unit): JSONObject {
        val n = m.getInt("n")
        val line = Line().also { lines[n] = it }
        try {
            val c = connect(m, 180_000).also { line.open = it }
            if (line.stopped) return JSONObject().put("status", 0)
            val status = c.responseCode
            if (status !in 200..299) return JSONObject().put("status", status).put("body", c.body()?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty())
            c.body()?.let { pieces(it, piece) }
            return JSONObject().put("status", status)
        } catch (e: Exception) {
            if (line.stopped) return JSONObject().put("status", 0)
            throw e
        } finally { lines.remove(n); line.open?.disconnect() }
    }

    /** A large file to the disk. Returns its SHA-256; `part` hears how much is done, from 0 to 1. GitHub sends to its store of files: https only. */
    fun download(from: String, to: File, part: (Double) -> Unit): String {
        var url = URL(from)
        repeat(5) {
            if (url.protocol != "https") throw IOException("Лише захищені адреси https")
            val c = url.openConnection() as HttpURLConnection
            c.connectTimeout = 15_000
            c.readTimeout = 60_000
            c.instanceFollowRedirects = false
            try {
                when (val status = c.responseCode) {
                    in 300..399 -> { url = URL(url, c.getHeaderField("Location") ?: throw IOException("Файл не знайдено")); return@repeat }
                    200 -> {
                        val all = c.contentLengthLong
                        val sum = MessageDigest.getInstance("SHA-256")
                        var done = 0L
                        var told = 0.0
                        c.inputStream.use { i -> to.outputStream().use { o ->
                            val buf = ByteArray(1 shl 16)
                            while (true) {
                                val n = i.read(buf)
                                if (n < 0) break
                                o.write(buf, 0, n); sum.update(buf, 0, n); done += n
                                val now = if (all > 0) done.toDouble() / all else 0.0
                                if (now - told >= .01) { told = now; part(now) }
                            }
                        } }
                        return sum.digest().joinToString("") { "%02x".format(it) }
                    }
                    else -> throw IOException("Файл не віддали: $status")
                }
            } finally { c.disconnect() }
        }
        throw IOException("Забагато переадресацій")
    }

    fun stop(n: Int) { lines[n]?.let { it.stopped = true; it.open?.disconnect() } }
    fun stopAll() = lines.keys.toList().forEach(::stop)

    private fun connect(m: JSONObject, patience: Int): HttpURLConnection {
        val url = URL(m.getString("url"))
        if (url.protocol != "https") throw IOException("Лише захищені адреси https")
        val c = url.openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = patience
        c.instanceFollowRedirects = false
        c.useCaches = false
        c.requestMethod = m.optString("method", "GET")
        m.optJSONObject("headers")?.let { h -> h.keys().forEach { c.setRequestProperty(it, h.getString(it)) } }
        if (!m.isNull("body")) {
            val body = m.getString("body").toByteArray()
            c.doOutput = true
            c.setFixedLengthStreamingMode(body.size)
            c.outputStream.use { it.write(body) }
        }
        return c
    }

    private fun HttpURLConnection.body(): InputStream? = if (responseCode >= 400) errorStream else inputStream

    companion object {
        /** Whole characters only: neither a letter nor an emoji is ever cut in two. */
        fun pieces(from: InputStream, piece: (String) -> Unit) = from.reader(Charsets.UTF_8).use { r ->
            val buf = CharArray(8192)
            var kept = 0
            while (true) {
                val n = r.read(buf, kept, buf.size - kept)
                if (n < 0) break
                val all = kept + n
                kept = if (all > 0 && buf[all - 1].isHighSurrogate()) 1 else 0
                if (all > kept) piece(String(buf, 0, all - kept))
                if (kept == 1) buf[0] = buf[all - 1]
            }
        }
    }
}
