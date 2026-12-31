package app.skynet.phone

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.edit
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * New versions of the app, from our own site. `update.json` there names the newest one and its files; 404 means that there is none.
 * The page looks and downloads while it is open; this looks twice a day when it is not, and says so with a notification.
 */
class Updates : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                context.cacheDir.resolve(FOLDER).deleteRecursively()
                Notice.show(context, "update", "done", context.getString(R.string.updated, nice(version(context))), context.getString(R.string.updated_text), "home")
                watch(context)
            }
            Intent.ACTION_BOOT_COMPLETED -> watch(context)
            LOOK -> if (!MainActivity.front) goAsync().let { wait -> Thread { try { look(context) } catch (_: IOException) { /* the next time */ } finally { wait.finish() } }.start() }
        }
    }

    private fun look(context: Context) {
        val new = try { JSONObject(Net().text(SITE + "update.json") ?: return) } catch (_: JSONException) { return }
        val name = new.optString("version").removePrefix("v")
        if (new.optJSONObject("apk") == null || !newer(name, version(context)) || name == told(context)) return
        tell(context, name)
        Notice.show(context, "update", "done", context.getString(R.string.new_version, nice(name)), context.getString(R.string.new_version_text), "home")
    }

    companion object {
        const val SITE = "https://oko794314-cmyk.github.io/skynet-releases/"
        private const val LOOK = "app.skynet.phone.LOOK"
        private const val FOLDER = "update"

        fun file(context: Context): File = context.cacheDir.resolve(FOLDER).apply { mkdirs() }.resolve("Skynet.apk")
        fun version(context: Context) = context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()

        /** Files are taken only from the site itself. */
        fun ours(url: String) = url.startsWith(SITE) && ".." !in url && '%' !in url && '\\' !in url

        fun newer(a: String, b: String): Boolean {
            val (x, y) = listOf(a, b).map { v -> v.removePrefix("v").split(".").map { it.toIntOrNull() ?: return false } }
            for (i in 0 until 3) { val p = x.getOrElse(i) { 0 }; val q = y.getOrElse(i) { 0 }; if (p != q) return p > q }
            return false
        }

        /** «1.1.0» reads as «1.1». */
        fun nice(v: String) = v.replace(Regex("""^(\d+\.\d+)\.0$"""), "$1")

        private fun kept(context: Context) = context.getSharedPreferences("updates", Context.MODE_PRIVATE)
        private fun told(context: Context) = kept(context).getString("told", "")
        /** The person has heard of this version already: one notification is enough. */
        fun tell(context: Context, version: String) = kept(context).edit { putString("told", version) }

        fun watch(context: Context) {
            val go = PendingIntent.getBroadcast(context, 0, Intent(context, Updates::class.java).setAction(LOOK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            context.getSystemService(AlarmManager::class.java).setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + AlarmManager.INTERVAL_HALF_DAY, AlarmManager.INTERVAL_HALF_DAY, go)
        }
    }
}
