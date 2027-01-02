package app.skynet.phone

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.time.LocalTime
import java.time.format.DateTimeFormatter

private val HOUR = DateTimeFormatter.ofPattern("HH:mm")

/** The alarm rings: our own melody, the same as on the computer, louder and louder, until the person answers. Not answered in five minutes, it comes back, three times at most. */
class AlarmRing : Service() {
    private var player: MediaPlayer? = null
    private var awake: PowerManager.WakeLock? = null
    private val hand = Handler(Looper.getMainLooper())
    private var id = 0
    private var again = 0
    private var title = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, start: Int): Int {
        when (intent?.action) {
            LATER -> { if (on) Alarms.later(this, id, 1); end(); return START_NOT_STICKY }
            null -> { end(); return START_NOT_STICKY }
        }
        if (intent!!.action == STOP) { end(); return START_NOT_STICKY }
        hush() // a second alarm takes the place of the first
        id = intent.getIntExtra("id", 0); again = intent.getIntExtra("again", 0); title = intent.getStringExtra("title").orEmpty(); name = title
        try { ServiceCompat.startForeground(this, 9, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) }
        catch (_: Exception) { Notice.show(this, "alarm", "remind", title.ifEmpty { getString(R.string.alarm) }, LocalTime.now().format(HOUR), "morning"); stopSelf(); return START_NOT_STICKY }
        on = true
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "skynet:alarm").apply { acquire(PATIENCE + 10_000) }
        // with the permission Android opens the big screen by itself, but only while the phone still sleeps, so the light waits
        val big = Build.VERSION.SDK_INT < 34 || getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
        hand.postDelayed({ light() }, if (big) 4000L else 0L)
        play()
        getSystemService(Vibrator::class.java).vibrate(VibrationEffect.createWaveform(longArrayOf(0, 500, 700), 0), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
        hand.postDelayed({
            if (again < 3) Alarms.later(this, id, again + 1)
            else Notice.show(this, "alarm", "remind", getString(R.string.alarm_missed), title, "morning")
            end()
        }, PATIENCE)
        if (MainActivity.front) startActivity(Intent(this, AlarmActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return START_REDELIVER_INTENT
    }

    /** Android 14 may refuse to open the alarm over the lock. The screen lights up anyway, and the notification with both answers is on it. */
    @Suppress("DEPRECATION")
    private fun light() = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "skynet:alarm-light").acquire(60_000)

    private fun play() {
        val ways = listOf(Uri.parse("android.resource://$packageName/${R.raw.alarm}")) + listOf(RingtoneManager.TYPE_ALARM, RingtoneManager.TYPE_RINGTONE, RingtoneManager.TYPE_NOTIFICATION).flatMap { listOf(RingtoneManager.getActualDefaultRingtoneUri(this, it), RingtoneManager.getDefaultUri(it)) }.filterNotNull()
        for (melody in ways) {
            val p = MediaPlayer()
            try {
                p.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                p.setDataSource(this, melody); p.isLooping = true; p.prepare(); p.setVolume(.12f, .12f); p.start()
                player = p; louder(.12f); return
            } catch (_: Exception) { p.release() } // the melody was deleted or cannot be read: the next one
        }
    }
    private fun louder(v: Float) { player?.setVolume(v, v); if (v < 1f) hand.postDelayed({ louder(minOf(1f, v + .06f)) }, 1500) }

    private fun hush() {
        hand.removeCallbacksAndMessages(null)
        player?.run { try { stop() } catch (_: IllegalStateException) { }; release() }; player = null
        getSystemService(Vibrator::class.java).cancel()
        awake?.let { if (it.isHeld) it.release() }; awake = null
    }
    private fun end() { hush(); on = false; over?.invoke(); ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() { hush(); on = false; over?.invoke(); super.onDestroy() }

    private fun note() = NotificationCompat.Builder(this, CHANNEL).also {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.alarm), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false); lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC })
    }.setSmallIcon(R.drawable.note).setColor(getColor(R.color.peach)).setContentTitle(LocalTime.now().format(HOUR)).setContentText(title.ifEmpty { getString(R.string.alarm) })
        .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setOngoing(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setFullScreenIntent(screen(), true).setContentIntent(screen())
        .addAction(0, getString(R.string.alarm_later, Alarms.PAUSE), PendingIntent.getService(this, 1, say(this, LATER), PendingIntent.FLAG_IMMUTABLE))
        .addAction(0, getString(R.string.alarm_stop), PendingIntent.getService(this, 2, say(this, STOP), PendingIntent.FLAG_IMMUTABLE)).build()
    private fun screen() = PendingIntent.getActivity(this, 9, Intent(this, AlarmActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)

    companion object {
        private const val CHANNEL = "alarm"
        private const val PATIENCE = 5 * 60_000L
        private const val START = "start"
        const val STOP = "stop"
        const val LATER = "later"
        @Volatile var on = false
        @Volatile var name = ""
        /** The screen of the alarm, while it is open. */
        var over: (() -> Unit)? = null

        fun say(context: Context, what: String): Intent = Intent(context, AlarmRing::class.java).setAction(what)
        fun start(context: Context, id: Int, title: String, again: Int) {
            try { context.startForegroundService(say(context, START).putExtra("id", id).putExtra("title", title).putExtra("again", again)) }
            catch (_: IllegalStateException) { Notice.show(context, "alarm", "remind", title.ifEmpty { context.getString(R.string.alarm) }, LocalTime.now().format(HOUR), "morning") }
        }
    }
}

/** What is seen in the morning, over the lock: the hour, the mascot and two large answers. */
class AlarmActivity : ComponentActivity() {
    private val clock = Handler(Looper.getMainLooper())

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (!AlarmRing.on) { finish(); return }
        setShowWhenLocked(true); setTurnScreenOn(true)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        fun text(size: Float, color: Int, weight: Int) = TextView(this).apply { textSize = size; setTextColor(color); gravity = Gravity.CENTER; typeface = android.graphics.Typeface.create(resources.getFont(R.font.onest), weight, false) }
        val hour = text(92f, getColor(R.color.ink), 700).apply { letterSpacing = -.04f; includeFontPadding = false }
        val tick = object : Runnable { override fun run() { hour.text = LocalTime.now().format(HOUR); clock.postDelayed(this, 1000) } }
        val pet = ImageView(this).apply { setImageResource(R.drawable.pet); contentDescription = null }
        fun button(label: String, main: Boolean, what: String) = text(19f, if (main) Color.parseColor("#2B1408") else getColor(R.color.ink), 650).apply {
            text = label; isClickable = true; isFocusable = true; setPadding(0, px(21), 0, px(21))
            background = (if (main) GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#F9C89F"), Color.parseColor("#EBA06C"))) else GradientDrawable().apply { setColor(Color.parseColor("#1FFFEBD9")) }).apply { cornerRadius = 34 * dp }
            setOnClickListener { performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); startService(AlarmRing.say(context, what)); finish() }
        }
        fun row(h: Int, top: Int, weight: Float = 0f) = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, h, weight).apply { topMargin = px(top) }
        val wrap = LinearLayout.LayoutParams.WRAP_CONTENT
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#16110E"), Color.parseColor("#33211A"), Color.parseColor("#7A4630")))
            setPadding(px(24), 0, px(24), 0)
            setOnApplyWindowInsetsListener { v, all ->
                val bars = androidx.core.view.WindowInsetsCompat.toWindowInsetsCompat(all).getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.displayCutout())
                v.setPadding(px(24) + bars.left, bars.top + px(48), px(24) + bars.right, bars.bottom + px(28)); all
            }
            addView(hour, row(wrap, 0))
            addView(text(20f, getColor(R.color.peach), 600).apply { text = AlarmRing.name.ifEmpty { getString(if (LocalTime.now().hour in 4..11) R.string.alarm_hello else R.string.alarm) }; maxLines = 2 }, row(wrap, 6))
            addView(pet, row(0, 12, 1f))
            addView(button(getString(R.string.alarm_later, Alarms.PAUSE), false, AlarmRing.LATER), row(wrap, 16))
            addView(button(getString(R.string.alarm_stop), true, AlarmRing.STOP), row(wrap, 12))
        })
        if (Build.VERSION.SDK_INT < 35) @Suppress("DEPRECATION") { window.statusBarColor = Color.TRANSPARENT; window.navigationBarColor = Color.TRANSPARENT; androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false) }
        ObjectAnimator.ofFloat(pet, View.TRANSLATION_Y, 0f, -14 * dp).apply { duration = 1400; repeatCount = ValueAnimator.INFINITE; repeatMode = ValueAnimator.REVERSE }.start()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) { override fun handleOnBackPressed() { } }) // «back» does not take the answers away
        clock.post(tick)
        AlarmRing.over = { runOnUiThread { finish() } }
    }

    override fun onDestroy() { clock.removeCallbacksAndMessages(null); if (isFinishing) AlarmRing.over = null; super.onDestroy() }
}
