package app.skynet.phone

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import androidx.core.content.edit
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalTime
import java.time.ZonedDateTime

/** The alarm clock. The list lives here, not in the page: a repeated alarm finds its next day while the app is closed, also after a restart. */
class Alarms : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != RING) return arm(context) // the phone was restarted, or its clock was moved
        val id = intent.getIntExtra("id", 0)
        val list = kept(context)
        val one = (0 until list.length()).map(list::getJSONObject).firstOrNull { it.optInt("id") == id } ?: return
        val again = intent.getIntExtra("again", 0)
        if (again == 0) { if (!one.optBoolean("on")) return; if (one.optJSONArray("days").orEmpty().isEmpty()) one.put("on", false); write(context, list) } else later(context, null)
        arm(context)
        AlarmRing.start(context, id, one.optString("title"), again)
    }

    companion object {
        const val MOST = 20
        const val PAUSE = 10
        private const val RING = "app.skynet.phone.ALARM"

        private fun store(context: Context) = context.getSharedPreferences("alarms", Context.MODE_PRIVATE)
        private fun kept(context: Context) = JSONArray(store(context).getString("list", "[]"))
        private fun write(context: Context, list: JSONArray) = store(context).edit { putString("list", list.toString()) }
        private fun JSONArray?.orEmpty(): Set<Int> = this?.let { a -> (0 until a.length()).map(a::getInt).toSet() } ?: emptySet()

        /** The next moment of an alarm. `days`: 0 is Monday; none means the nearest such hour. */
        fun next(time: String, days: Set<Int>, now: ZonedDateTime): ZonedDateTime {
            val at = LocalTime.parse(time)
            return (0L..7L).map { now.toLocalDate().plusDays(it) }.filter { days.isEmpty() || it.dayOfWeek.value - 1 in days }.map { it.atTime(at).atZone(now.zone) }.first { it > now }
        }

        /** What the page shows. `quiet`: the volume of alarms is at zero; `full`: Android lets the alarm open over the lock. */
        fun view(context: Context): JSONObject {
            val list = kept(context); val now = ZonedDateTime.now()
            for (i in 0 until list.length()) list.getJSONObject(i).let { it.put("next", if (it.optBoolean("on")) next(it.getString("time"), it.optJSONArray("days").orEmpty(), now).toInstant().toEpochMilli() else 0) }
            return JSONObject().put("list", list).put("quiet", context.getSystemService(AudioManager::class.java).getStreamVolume(AudioManager.STREAM_ALARM) == 0)
                .put("full", Build.VERSION.SDK_INT < 34 || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent())
                .put("later", store(context).getLong("later", 0).takeIf { it > System.currentTimeMillis() } ?: 0)
        }

        fun set(context: Context, list: JSONArray) {
            val clean = JSONArray()
            for (i in 0 until minOf(list.length(), MOST)) {
                val a = list.getJSONObject(i); val id = a.getInt("id")
                if (id !in 1..MOST) throw Refused("Забагато будильників")
                LocalTime.parse(a.getString("time"))
                clean.put(JSONObject().put("id", id).put("time", a.getString("time")).put("days", JSONArray(a.optJSONArray("days").orEmpty().filter { it in 0..6 })).put("title", a.optString("title").take(60)).put("on", a.optBoolean("on")))
            }
            write(context, clean)
            arm(context)
        }

        private fun knock(context: Context, code: Int, id: Int, again: Int, flags: Int) =
            PendingIntent.getBroadcast(context, code, Intent(context, Alarms::class.java).setAction(RING).putExtra("id", id).putExtra("again", again), flags or PendingIntent.FLAG_IMMUTABLE)

        private fun at(context: Context, moment: Long, what: PendingIntent) {
            val clock = context.getSystemService(AlarmManager::class.java)
            val show = PendingIntent.getActivity(context, 8, Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("tab", "morning"), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            try { clock.setAlarmClock(AlarmManager.AlarmClockInfo(moment, show), what) } catch (_: SecurityException) { clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, moment, what) }
        }

        fun arm(context: Context) {
            val clock = context.getSystemService(AlarmManager::class.java); val list = kept(context); val now = ZonedDateTime.now()
            val on = (0 until list.length()).map(list::getJSONObject).filter { it.optBoolean("on") }.associateBy { it.getInt("id") }
            for (id in 1..MOST) {
                val a = on[id]
                if (a == null) knock(context, id, id, 0, PendingIntent.FLAG_NO_CREATE)?.let(clock::cancel)
                else at(context, next(a.getString("time"), a.optJSONArray("days").orEmpty(), now).toInstant().toEpochMilli(), knock(context, id, id, 0, PendingIntent.FLAG_UPDATE_CURRENT))
            }
            val wait = store(context).getLong("later", 0)
            if (wait > System.currentTimeMillis()) at(context, wait, knock(context, 100, store(context).getInt("laterId", 0), store(context).getInt("laterAgain", 1), PendingIntent.FLAG_UPDATE_CURRENT))
        }

        /** «Ще 10 хвилин»; null forgets it. */
        fun later(context: Context, id: Int?, again: Int = 1) {
            store(context).edit { if (id == null) remove("later") else { putLong("later", System.currentTimeMillis() + PAUSE * 60_000L); putInt("laterId", id); putInt("laterAgain", again) } }
            if (id != null) arm(context) else knock(context, 100, 0, 1, PendingIntent.FLAG_NO_CREATE)?.let(context.getSystemService(AlarmManager::class.java)::cancel)
        }
    }
}
