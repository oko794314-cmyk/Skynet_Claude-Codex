package app.skynet.phone

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/** A long task goes on while the person is in another app. Android demands a quiet notification for that, and it tells what is being done. */
class Busy : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        try { ServiceCompat.startForeground(this, 7, note(this, text), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) } catch (_: Exception) { stopSelf() } // the day's allowance of Android is used up
        if (text.isEmpty()) stopSelf()
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, type: Int) = stopSelf()
    /** The app was swiped away together with the page that did the work. */
    override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()
    override fun onDestroy() { on = false; super.onDestroy() }

    companion object {
        private const val CHANNEL = "busy"
        @Volatile private var on = false
        @Volatile private var text = ""

        /** Starts only from an open app: Android allows nothing else. An empty text ends it. */
        fun tell(context: Context, what: String) {
            text = what
            val me = Intent(context, Busy::class.java)
            if (what.isEmpty()) { if (on) context.stopService(me); on = false; return }
            if (on) { context.getSystemService(NotificationManager::class.java).notify(7, note(context, what)); return }
            if (!MainActivity.front) return
            try { context.startForegroundService(me); on = true } catch (_: IllegalStateException) { }
        }

        private fun note(context: Context, what: String) = NotificationCompat.Builder(context, CHANNEL).also {
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.channel_busy), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        }.setSmallIcon(R.drawable.note).setColor(context.getColor(R.color.peach)).setContentTitle(context.getString(R.string.working)).setContentText(what)
            .setProgress(0, 0, true).setOngoing(true).setOnlyAlertOnce(true).setCategory(NotificationCompat.CATEGORY_PROGRESS).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(PendingIntent.getActivity(context, 7, Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)).build()
    }
}
