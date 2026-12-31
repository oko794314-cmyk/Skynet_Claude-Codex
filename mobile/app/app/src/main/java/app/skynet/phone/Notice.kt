package app.skynet.phone

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** A notification that is seen: over the other app, with the mascot, a sound, and the colour of what it means. */
object Notice {
    private val COLORS = mapOf("done" to "#F0B486", "ask" to "#BBA0DC", "remind" to "#F2CF74", "pc" to "#A9CF9A", "bad" to "#E88B7A")
    private const val TAG = "say:"
    private const val SAY = "say2"
    private const val REMIND = "reminders2"

    fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    @android.annotation.SuppressLint("MissingPermission") // asked in allowed()
    fun show(context: Context, id: String, kind: String, title: String, text: String, tab: String) {
        if (!allowed(context)) return
        val channel = if (kind == "remind") REMIND else SAY
        listOf("reminders", "say").forEach(context.getSystemService(NotificationManager::class.java)::deleteNotificationChannel) // up to 1.0.7: the sound of a channel cannot be changed, only a new channel has another
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(channel, context.getString(if (kind == "remind") R.string.channel else R.string.channel_say), NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(Uri.parse("android.resource://${context.packageName}/${R.raw.notify}"), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            enableVibration(true); vibrationPattern = if (kind == "ask" || kind == "remind") longArrayOf(0, 120, 90, 120) else longArrayOf(0, 90); enableLights(true); lightColor = Color.parseColor("#F0B486")
        })
        val go = PendingIntent.getActivity(context, id.hashCode(), Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("tab", tab), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val color = Color.parseColor(COLORS[kind] ?: COLORS["done"])
        NotificationManagerCompat.from(context).notify(TAG + id, 1, NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.note).setColor(color).setLargeIcon(BitmapFactory.decodeResource(context.resources, R.drawable.face))
            .setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setCategory(if (kind == "remind") NotificationCompat.CATEGORY_REMINDER else NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setDefaults(NotificationCompat.DEFAULT_SOUND).setAutoCancel(true)
            .setContentIntent(go).addAction(0, context.getString(if (kind == "ask") R.string.answer else R.string.open), go).build())
    }

    /** The person has opened the app: what it wanted to say is on the screen now. Reminders stay until they are seen. */
    fun clear(context: Context) = context.getSystemService(NotificationManager::class.java).activeNotifications.filter { it.tag?.startsWith(TAG) == true && it.notification.channelId == SAY }.forEach { NotificationManagerCompat.from(context).cancel(it.tag, it.id) }
}
