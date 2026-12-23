package app.skynet.phone

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import org.json.JSONArray

/** Reminders of the day plan and the timer. The page sends the whole list each time; it survives a restart of the phone. */
class Reminders : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == RING) ring(context, intent) else set(context, kept(context))
    }

    private fun ring(context: Context, intent: Intent) {
        if (MainActivity.front) return // the page rings itself
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val id = intent.getStringExtra("id").orEmpty()
        val show = Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("tab", if (id == "timer") "home" else "morning")
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.channel), NotificationManager.IMPORTANCE_HIGH))
        NotificationManagerCompat.from(context).notify(id, 1, NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.note).setColor(context.getColor(R.color.peach))
            .setContentTitle(intent.getStringExtra("title")).setContentText(intent.getStringExtra("text"))
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setDefaults(NotificationCompat.DEFAULT_ALL).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, id.hashCode(), show, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).build())
    }

    companion object {
        private const val RING = "app.skynet.phone.RING"
        private const val CHANNEL = "reminders"
        private const val MOST = 60

        fun keep(context: Context, list: JSONArray) {
            context.getSharedPreferences("reminders", Context.MODE_PRIVATE).edit { putString("list", list.toString()) }
            set(context, list)
        }

        private fun kept(context: Context) = JSONArray(context.getSharedPreferences("reminders", Context.MODE_PRIVATE).getString("list", "[]"))

        private fun set(context: Context, list: JSONArray) {
            val clock = context.getSystemService(AlarmManager::class.java)
            val exact = Build.VERSION.SDK_INT < 31 || clock.canScheduleExactAlarms()
            for (i in 0 until MOST) {
                val r = list.optJSONObject(i)
                val at = r?.optLong("at") ?: 0
                val ring = Intent(context, Reminders::class.java).setAction(RING)
                if (r == null || at <= System.currentTimeMillis()) {
                    PendingIntent.getBroadcast(context, i, ring, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let(clock::cancel)
                    continue
                }
                ring.putExtra("id", r.optString("id")).putExtra("title", r.optString("title")).putExtra("text", r.optString("text"))
                val it = PendingIntent.getBroadcast(context, i, ring, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                if (exact) clock.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, it) else clock.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, it)
            }
        }
    }
}
