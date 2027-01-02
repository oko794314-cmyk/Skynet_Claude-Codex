package app.skynet.phone

import android.Manifest
import android.app.AlarmManager
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.PersistableBundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.webkit.WebView
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.graphics.drawable.toBitmap
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/** What went wrong, in words for the person. `code` is for the page: "cancel" means they changed their mind. */
class Refused(message: String, val code: String? = null) : Exception(message)

/** Answers mobile/web/phone/native.js: the page asks {n, do, …}, gets {n, ok, value} or {n, error}. */
class Bridge(private val home: MainActivity, private val web: WebView) : WebViewCompat.WebMessageListener {
    private val vault by lazy { Vault(home) }
    private val net = Net()
    private val voice = Voice(home)
    private val work = Executors.newCachedThreadPool()
    private val order = Executors.newSingleThreadExecutor() // the vault is written in the order the page asked
    private val sound = home.getSystemService(AudioManager::class.java)
    private var page: JavaScriptReplyProxy? = null
    private var early: JSONObject? = null

    override fun onPostMessage(view: WebView, message: WebMessageCompat, from: Uri, isMainFrame: Boolean, reply: JavaScriptReplyProxy) {
        if (!isMainFrame) return
        if (page != reply) { page = reply; home.dress() }
        val m = JSONObject(message.data ?: return)
        val call = Call(m.getInt("n"), reply)
        try { run(m, call) } catch (e: Exception) { call.no(e) }
    }

    /** false: the page is not there yet, so the caller has to manage without it. */
    fun tell(event: String, value: Any? = null): Boolean {
        val m = JSONObject().put("event", event).put("value", value)
        val to = page ?: run { if (event == "open" || event == "woke") early = m; return false }
        to.postMessage(m.toString())
        return true
    }

    fun close() { net.stopAll(); voice.close(); work.shutdown(); order.shutdown() }

    private inner class Call(val n: Int, private val to: JavaScriptReplyProxy) {
        private fun send(m: JSONObject) { home.runOnUiThread { if (!home.isDestroyed && page == to) to.postMessage(m.put("n", n).toString()) } }
        fun part(value: Any) = send(JSONObject().put("part", value))
        fun ok(value: Any? = null) = send(JSONObject().put("ok", true).put("value", value ?: JSONObject.NULL))
        fun no(e: Exception) = send(JSONObject().put("error", (e as? Refused)?.message ?: if (e is IOException) "Немає зв’язку. Перевір інтернет" else e.message ?: e.javaClass.simpleName).put("code", (e as? Refused)?.code))
        fun later(on: java.util.concurrent.Executor = work, what: () -> Any?) = on.execute { try { ok(what()) } catch (e: Exception) { no(e) } }
    }

    private fun run(m: JSONObject, call: Call) {
        when (val what = m.getString("do")) {
            "device" -> { call.ok(JSONObject().put("name", name()).put("id", Settings.Secure.getString(home.contentResolver, Settings.Secure.ANDROID_ID) ?: "").put("version", home.packageManager.getPackageInfo(home.packageName, 0).versionName)); early?.let { early = null; web.postDelayed({ page?.postMessage(it.toString()) }, 1500) } }
            "net.ip" -> call.later { // where the computer in the same Wi-Fi can reach this phone
                JSONArray(java.net.NetworkInterface.getNetworkInterfaces().asSequence().filter { it.isUp && !it.isLoopback && !it.isVirtual }
                    .flatMap { it.inetAddresses.asSequence() }.filter { it is java.net.Inet4Address && it.isSiteLocalAddress }.map { it.hostAddress }.take(4).toList())
            }
            "secret.get" -> call.later(order) { vault.read() }
            "secret.set" -> call.later(order) { vault.write(m.getString("value")); null }
            "hardware" -> call.later { Hardware.prove(m.getString("text"), m.getLong("at")) }
            "http" -> call.later { net.ask(m) }
            "http.stream" -> call.later { net.stream(m, call::part) }
            "http.stop" -> { net.stop(m.getInt("id")); call.ok() }
            "scan" -> home.scan(call::ok)
            "qr" -> call.later { qr(m.getString("text")) }
            "bio" -> lock(m.getString("title"), call)
            "remind" -> remind(m.getJSONArray("list"), call)
            "alarm.list" -> call.ok(Alarms.view(home))
            "alarm.set" -> alarms(m.getJSONArray("list"), call)
            "alarm.enough" -> { Alarms.later(home, null); call.ok(Alarms.view(home)) }
            "alarm.full" -> { if (Build.VERSION.SDK_INT >= 34) home.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${home.packageName}"))); call.ok() }
            "open" -> if (home.browse(m.getString("url"))) call.ok() else throw Refused("Не вдалося відкрити цей сайт")
            "apps" -> call.later(what = ::apps)
            "app.icon" -> call.later { icon(m.getString("id")) }
            "launch" -> launch(m.getString("id"), call)
            "volume" -> call.ok(volume(if (m.has("level")) m.getDouble("level") else null))
            "speak" -> voice.speak(m.getString("text"), call::ok) { call.no(Refused(it)) }
            "hush" -> { voice.hush(); call.ok() }
            "listen" -> home.allow(Manifest.permission.RECORD_AUDIO) { yes ->
                if (!yes) call.no(Refused("Дозволь мікрофон: Налаштування телефона, Програми, Skynet, Дозволи"))
                else voice.listen({ call.part(JSONObject().put("level", it)) }, { call.part(JSONObject().put("thinking", true)) }, call::ok) { call.no(Refused(it)) }
            }
            "listen.stop" -> { voice.stop(); call.ok() }
            "listen.cancel" -> { voice.cancel(); call.ok() }
            "copy" -> { copy(m.getString("text")); call.ok() }
            "save" -> call.later { save(m.getString("name"), m.optString("type"), Base64.decode(m.getString("data"), Base64.DEFAULT)); null }
            "buzz" -> { home.getSystemService(Vibrator::class.java).vibrate(if (m.optBoolean("short")) VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK) else VibrationEffect.createWaveform(longArrayOf(0, 90, 80, 90), -1)); call.ok() }
            "notify.allow" -> if (Notice.allowed(home) || !m.optBoolean("ask") || Build.VERSION.SDK_INT < 33) call.ok(Notice.allowed(home)) else home.allow(Manifest.permission.POST_NOTIFICATIONS) { call.ok(it) }
            "wake" -> wake(m, call)
            "wake.take" -> microphone(call) { call.later { WakeEar.take(home, m.optBoolean("first"), call::part) } }
            "wake.enough" -> { WakeEar.enoughTaking(); call.ok() }
            "wake.over" -> { home.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${home.packageName}"))); call.ok() }
            "update.look" -> call.later { Updates.watch(home); Updates.newest(home, net) }
            "update.early" -> { if (m.has("on")) Updates.early(home, m.getBoolean("on")); call.ok(Updates.early(home)) }
            "update.get" -> call.later { fetch(m.getJSONArray("urls").let { a -> List(a.length()) { a.getString(it) } }, m.optLong("size"), m.getString("sum"), call::part); Updates.tell(home, m.getString("version")); home.packageManager.canRequestPackageInstalls() }
            "update.install" -> call.later { install(m.getString("sum")); null }
            "web.go" -> home.walker.go(m.getString("url"), call::ok)
            "web.settle" -> home.walker.settle(call::ok)
            "web.run" -> home.walker.run(m.getString("js"), call::ok)
            "web.show" -> home.walker.show(m.getString("title")) { call.ok() }
            "web.shot" -> home.walker.shot { raw -> call.later { raw?.let { b -> ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 62, it); b.recycle() }.let { Base64.encodeToString(it.toByteArray(), Base64.NO_WRAP) } } } }
            "web.close" -> { home.walker.close(); call.ok() }
            "contacts" -> home.allow(Manifest.permission.READ_CONTACTS) { yes ->
                if (yes) call.later { People.all(home) } else call.no(Refused("Дозволь контакти: Налаштування телефона, Програми, Skynet, Дозволи"))
            }
            "call" -> home.allow(Manifest.permission.CALL_PHONE) { yes -> try { call.ok(People.call(home, m.getString("number"), yes)) } catch (e: Refused) { call.no(e) } }
            "message" -> { People.message(home, m.getString("way"), m.optString("number"), m.optString("nick"), m.getString("text")); call.ok() }
            "notify" -> { if (m.optBoolean("clear")) Notice.clear(home) else Notice.show(home, m.getString("id"), m.getString("kind"), m.getString("title"), m.optString("text"), m.optString("tab")); call.ok() }
            "busy" -> { Busy.tell(home, m.getString("text")); call.ok() }
            "leave" -> { home.moveTaskToBack(true); call.ok() }
            else -> throw Refused("Ця версія додатка ще не вміє «$what». Онови її")
        }
    }

    private fun name() = Settings.Global.getString(home.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: Build.MODEL

    /** The same picture as the computer draws: dark on white with a quiet edge of three. */
    private fun qr(text: String): String {
        val b = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 3))
        val dots = buildString { for (y in 0 until b.height) for (x in 0 until b.width) if (b[x, y]) append("M$x ${y}h1v1h-1z") }
        return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 ${b.width} ${b.height}\" shape-rendering=\"crispEdges\"><path fill=\"#fff\" d=\"M0 0h${b.width}v${b.height}H0z\"/><path fill=\"#1a1410\" d=\"$dots\"/></svg>"
    }

    /** A finger, a face, or the phone's own PIN. */
    private fun lock(title: String, call: Call) {
        val ways = BIOMETRIC_WEAK or DEVICE_CREDENTIAL
        if (BiometricManager.from(home).canAuthenticate(ways) != BiometricManager.BIOMETRIC_SUCCESS) throw Refused("Спершу постав на телефон блокування екрана", "none")
        BiometricPrompt(home, ContextCompat.getMainExecutor(home), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = call.ok()
            override fun onAuthenticationError(code: Int, text: CharSequence) = call.no(Refused(text.toString(), if (code in GAVE_UP) "cancel" else null))
        }).authenticate(BiometricPrompt.PromptInfo.Builder().setTitle(title).setAllowedAuthenticators(ways).build())
    }

    private fun remind(list: JSONArray, call: Call) {
        Reminders.keep(home, list)
        val exact = Build.VERSION.SDK_INT < 31 || home.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
        if (list.length() > 0 && Build.VERSION.SDK_INT >= 33) home.allow(Manifest.permission.POST_NOTIFICATIONS) { call.ok(it && exact) } else call.ok(exact)
    }

    /** «Прокидатись від фрази»: looks, changes, and fetches the recognizer the first time. */
    private fun wake(m: JSONObject, call: Call) {
        val phrase = m.optString("phrase").trim().ifEmpty { null }
        if (phrase != null && !WakePhrase.fits(phrase)) throw Refused("Таку фразу краще запиши голосом: словами чую лише від двох до п’яти слів")
        if (m.has("plug")) WakeEar.set(home, plug = m.getBoolean("plug"))
        if (m.optBoolean("own") && WakeEar.recorded(home)) WakeEar.choose(home, true)
        if (m.has("on") && !m.getBoolean("on")) { WakeEar.set(home, on = false); WakeEar.stop(home); return call.ok(WakeEar.view(home)) }
        if (!m.has("on") && (phrase == null || !WakeEar.on(home))) { phrase?.let { WakeEar.set(home, phrase = it) }; return call.ok(WakeEar.view(home)) }
        val written = phrase != null || !WakeEar.own(home)
        if (written && !WakeEar.able) throw Refused("Цей телефон чує лише фразу, записану голосом")
        microphone(call) {
            call.later {
                if (written) WakeEar.fetch(home, net, call::part)
                WakeEar.set(home, on = true, phrase = phrase)
                listening()
                WakeEar.view(home)
            }
        }
    }
    private fun listening() = home.runOnUiThread { if (Build.VERSION.SDK_INT >= 33) home.allow(Manifest.permission.POST_NOTIFICATIONS) { WakeEar.start(home) } else WakeEar.start(home) }
    private fun microphone(call: Call, then: () -> Unit) = home.allow(Manifest.permission.RECORD_AUDIO) { yes -> if (yes) then() else call.no(Refused("Дозволь мікрофон: Налаштування телефона, Програми, Skynet, Дозволи")) }

    /** An alarm is answered from its notification: without them it would ring with nothing to press. */
    private fun alarms(list: JSONArray, call: Call) {
        val any = (0 until list.length()).any { list.getJSONObject(it).optBoolean("on") }
        fun save(yes: Boolean) = try { if (any && !yes) throw Refused("Дозволь сповіщення Скайнета, без них будильник не покажеться на екрані"); Alarms.set(home, list); call.ok(Alarms.view(home)) } catch (e: Refused) { call.no(e) }
        if (any && Build.VERSION.SDK_INT >= 33) home.allow(Manifest.permission.POST_NOTIFICATIONS, ::save) else save(true)
    }

    private fun launchers() = home.packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).filter { it.activityInfo.packageName != home.packageName }

    private fun apps() = JSONArray(launchers().distinctBy { it.activityInfo.packageName }.map { JSONObject().put("id", it.activityInfo.packageName).put("name", it.loadLabel(home.packageManager).toString()) })

    private fun icon(id: String): String? {
        val app = launchers().firstOrNull { it.activityInfo.packageName == id } ?: launchers().firstOrNull { it.loadLabel(home.packageManager).toString().equals(id, true) } ?: return null
        val out = ByteArrayOutputStream()
        app.loadIcon(home.packageManager).toBitmap(144, 144).compress(Bitmap.CompressFormat.PNG, 100, out)
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    private fun launch(id: String, call: Call) {
        home.startActivity(home.packageManager.getLaunchIntentForPackage(id) ?: throw Refused("Такої програми на телефоні немає"))
        call.ok()
    }

    private fun volume(level: Double?): Double {
        val most = sound.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (level != null) sound.setStreamVolume(AudioManager.STREAM_MUSIC, (level.coerceIn(0.0, 1.0) * most).roundToInt(), 0)
        return sound.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / most
    }

    /** Marked as private: recovery codes are copied here too, so the system does not show them on the screen. */
    private fun copy(text: String) {
        val clip = ClipData.newPlainText("Skynet", text)
        if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
        home.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    private fun save(name: String, type: String, data: ByteArray) {
        val about = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name.replace(Regex("[\\\\/:*?\"<>|]"), " ").take(80))
            put(MediaStore.Downloads.MIME_TYPE, type.substringBefore(';').ifBlank { "application/octet-stream" })
            put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Skynet")
        }
        val to = home.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about) ?: throw Refused("Не вдалося зберегти файл")
        home.contentResolver.openOutputStream(to)!!.use { it.write(data) }
    }

    /** The new version to the disk, whole or not at all. What is already there is not downloaded again. */
    private fun fetch(urls: List<String>, size: Long, sum: String, part: (Any) -> Unit) {
        if (urls.isEmpty() || !urls.all(Updates::ours)) throw Refused("Це не файл Скайнета")
        val file = Updates.file(home)
        if (file.exists() && Net.sha256(file) == sum) return
        val half = file.resolveSibling("Skynet.apk.part")
        if (net.download(urls, size, half, part) != sum) { half.delete(); throw Refused("Файл завантажився пошкодженим. Спробуй ще раз") }
        val new = home.packageManager.getPackageArchiveInfo(half.path, 0)
        val now = home.packageManager.getPackageInfo(home.packageName, 0)
        if (new?.packageName != home.packageName || new.longVersionCode <= now.longVersionCode) { half.delete(); throw Refused("У тебе вже найновіша версія") }
        if (!half.renameTo(file)) throw Refused("На телефоні закінчилось місце")
    }

    /** Android shows its own window and asks the person; it also checks that both versions are signed with the same key. */
    private fun install(sum: String) {
        val file = Updates.file(home)
        if (!file.exists() || Net.sha256(file) != sum) { file.delete(); throw Refused("Файл завантажився пошкодженим. Спробуй ще раз") }
        val at = FileProvider.getUriForFile(home, "${home.packageName}.files", file)
        home.runOnUiThread { home.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(at, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
    }

    private companion object {
        val GAVE_UP = setOf(BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_CANCELED)
    }
}
