package app.skynet.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineNemoEncDecCtcModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig
import org.itadaki.bzip2.BZip2InputStream
import org.json.JSONObject
import java.io.File
import java.io.IOException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * «Скайнет, прокидайся»: the phone waits for one phrase, also while the app is closed. A phrase recorded by the person is known by its sound
 * ([Sounds]). A written one is read: silence costs almost nothing, and when somebody speaks,
 * NVIDIA's FastConformer (CC BY 4.0, run by sherpa-onnx) reads it on the phone and [WakePhrase] looks for the phrase. The sound stays in memory for
 * some seconds, it is not saved and goes nowhere.
 *
 * What Android demands: this starts only from the open app, a notification stays while the microphone is on, and after a restart
 * of the phone the app has to be opened once.
 */
class WakeEar : Service() {
    @Volatile private var over = false
    private var work: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int {
        if (intent?.action == OFF) { set(this, on = false); state = ""; stopSelf(); return START_NOT_STICKY }
        try { ServiceCompat.startForeground(this, 11, note(), if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0) }
        catch (_: Exception) { sleeping(this); stopSelf(); return START_NOT_STICKY } // Android brought it back by itself, without the microphone
        if (work == null) work = Thread({ try { listen() } catch (e: Throwable) { if (!over) { state = "Не вдалося слухати: ${e.message}"; stopSelf() } } }, "wake").apply { priority = Thread.MAX_PRIORITY; start() }
        return START_STICKY
    }

    override fun onDestroy() { over = true; work?.interrupt(); if (state == WAITS || state == READIES) state = ""; super.onDestroy() }

    /** What can tell that the phrase was said: null for no, otherwise what was said after it. */
    private interface Judge { fun hear(x: FloatArray): String?; fun clear(); fun close() }

    /** The phrase in the person's own voice, by its sound. */
    private class BySound(context: Context) : Judge {
        private val takes = takes(context)
        private var matcher = Sounds.Matcher(takes)
        override fun hear(x: FloatArray) = if (matcher.heard(x)) "" else null
        override fun clear() { matcher = Sounds.Matcher(takes) }
        override fun close() { }
    }

    /** The phrase in letters: the recognizer reads what was said. */
    private inner class ByWords : Judge {
        private val vad = Vad(assets, VadModelConfig(sileroVadModelConfig = SileroVadModelConfig(model = "silero_vad.onnx", threshold = .35f, minSilenceDuration = .1f, minSpeechDuration = .1f, windowSize = 512, maxSpeechDuration = 20f), sampleRate = RATE, numThreads = 1))
        private val model = folder(this@WakeEar).let { OfflineRecognizer(null, OfflineRecognizerConfig(featConfig = FeatureConfig(sampleRate = RATE, featureDim = 80), modelConfig = OfflineModelConfig(
            nemo = OfflineNemoEncDecCtcModelConfig(File(it, "model.int8.onnx").path), tokens = File(it, "tokens.txt").path, numThreads = 2))) }
        private val pieces = Pieces(vad)
        private var hit: String? = null
        override fun hear(x: FloatArray): String? {
            val (sound, whole) = pieces.add(x) ?: return null
            // heard at the short pause, and only silence since then: nothing new to read, answer at once
            val rest = (if (whole && hit != null && !pieces.spoke) hit else WakePhrase.after(read(model, sound), phrase(this@WakeEar)) ?: hit) ?: return null
            if (!whole) { hit = rest; pieces.goOn(); return null } // perhaps the person still speaks: «…, відкрий ютуб»
            hit = null
            return rest
        }
        override fun clear() { pieces.clear(); hit = null }
        override fun close() { model.release(); vad.release() }
    }

    private fun listen() {
        while (!over) {
            val mine = changed
            state = READIES
            val judge = if (own(this)) BySound(this) else ByWords()
            try { wait(judge) { over || changed != mine } } finally { judge.close() }
        }
    }

    @SuppressLint("MissingPermission") // checked in start()
    private fun wait(judge: Judge, enough: () -> Boolean) {
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "skynet:wake")
        var mic: AudioRecord? = null
        try {
            val raw = ShortArray(STEP)
            state = WAITS
            while (!enough()) {
                if (busy()) {
                    mic?.run { stop(); release() }; mic = null; judge.clear()
                    if (awake.isHeld) awake.release()
                    Thread.sleep(250); continue
                }
                val m = mic ?: open()?.also { mic = it }
                if (m == null) { Thread.sleep(3000); continue }
                if (!awake.isHeld) awake.acquire(12 * 3600_000L)
                val n = m.read(raw, 0, STEP)
                if (n <= 0) { m.release(); mic = null; Thread.sleep(500); continue }
                val rest = judge.hear(FloatArray(n) { raw[it] / 32768f }) ?: continue
                if (busy() || enough()) continue
                judge.clear()
                mic?.run { stop(); release() }; mic = null
                hold(4000)
                call(rest)
            }
        } finally { mic?.release(); if (awake.isHeld) awake.release() }
    }

    /** The microphone belongs to somebody else now: a call, the alarm, or Skynet itself, which already listens. */
    private fun busy() = SystemClock.elapsedRealtime() < until || AlarmRing.on || getSystemService(AudioManager::class.java).mode != AudioManager.MODE_NORMAL ||
        plug(this) && !getSystemService(BatteryManager::class.java).isCharging

    private fun read(model: OfflineRecognizer, sound: FloatArray): String {
        val top = sound.maxOf { abs(it) }; val g = min(12f, .6f / max(.001f, top))
        val s = model.createStream()
        try { s.acceptWaveform(FloatArray(sound.size) { sound[it] * g }, RATE); model.decode(s); return model.getResult(s).text } finally { s.release() }
    }

    /** The phrase was said: a short sign at once, then the open app begins the talk. */
    private fun call(rest: String) {
        said = rest
        getSystemService(Vibrator::class.java).vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE))
        try { ToneGenerator(AudioManager.STREAM_MUSIC, 55).run { startTone(ToneGenerator.TONE_PROP_ACK, 160); Thread.sleep(180); release() } } catch (_: RuntimeException) { }
        val go = Intent(this, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("woke", true)
        val power = getSystemService(PowerManager::class.java)
        @Suppress("DEPRECATION")
        if (!power.isInteractive) power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "skynet:wake-light").acquire(10_000)
        if (MainActivity.front || Settings.canDrawOverlays(this)) { startActivity(go); return }
        // without «поверх інших програм» Android opens nothing by itself: a notification to tap, and over the lock the whole screen
        val tap = PendingIntent.getActivity(this, 12, go, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val all = getSystemService(NotificationManager::class.java)
        all.createNotificationChannel(NotificationChannel(CALL, getString(R.string.channel_woke), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) })
        all.notify(12, NotificationCompat.Builder(this, CALL).setSmallIcon(R.drawable.note).setColor(getColor(R.color.peach)).setContentTitle(getString(R.string.woke)).setContentText(getString(R.string.woke_text))
            .setPriority(NotificationCompat.PRIORITY_MAX).setCategory(NotificationCompat.CATEGORY_CALL).setFullScreenIntent(tap, true).setContentIntent(tap).setAutoCancel(true).setTimeoutAfter(30_000).build())
    }

    private fun note() = NotificationCompat.Builder(this, CHANNEL).also {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_wake), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    }.setSmallIcon(R.drawable.note).setColor(getColor(R.color.peach)).setContentTitle(if (own(this)) getString(R.string.waits_own) else getString(R.string.waits, phrase(this))).setContentText(getString(R.string.waits_text))
        .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setContentIntent(PendingIntent.getActivity(this, 11, Intent(this, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE))
        .addAction(0, getString(R.string.waits_off), PendingIntent.getService(this, 11, Intent(this, WakeEar::class.java).setAction(OFF), PendingIntent.FLAG_IMMUTABLE)).build()

    /**
     * Cuts the sound into what was said between two pauses. A short pause already gives a piece to read, and of a long speech (a TV)
     * a window goes by: read twice, the phrase is heard more often. The numbers were chosen with mobile/check/wake.py.
     */
    private class Pieces(private val vad: Vad) {
        private val before = ArrayDeque<FloatArray>()
        private var now = mutableListOf<FloatArray>()
        private var quiet = 0f; private var silent = 0f; private var loudest = .05f; private var more = false; private var told = false
        private var pending: FloatArray? = null
        /** There was a voice after [goOn]. */
        var spoke = false; private set
        private var x1 = 0f; private var x2 = 0f; private var y1 = 0f; private var y2 = 0f
        private fun long() = now.sumOf { it.size } / RATE.toFloat()

        fun clear() { before.clear(); now.clear(); quiet = 0f; more = false; told = false; pending = null; vad.reset() }
        /** The phrase is there: wait for the end of what the person says. */
        fun goOn() { more = true; spoke = false }

        /** Without the hum below 120 Hz: a fan, a car, a hand on the table. */
        private fun clean(x: FloatArray) = FloatArray(x.size) { i ->
            val y = 0.96722728f * x[i] - 1.93445457f * x1 + 0.96722728f * x2 + 1.93338023f * y1 - 0.93552890f * y2
            x2 = x1; x1 = x[i]; y2 = y1; y1 = y; y
        }

        /** The sound, and true when the person has finished; null when there is nothing to read yet. */
        fun add(raw: FloatArray): Pair<FloatArray, Boolean>? {
            val x = clean(raw)
            pending?.let { if (!more) now = mutableListOf(it) }; pending = null // the window went by without the phrase
            val loud = sqrt(x.fold(0f) { a, v -> a + v * v } / x.size)
            silent = if (loud > QUIET) 0f else silent + x.size / RATE.toFloat()
            if (silent > 1.5f && now.isEmpty()) { before.addLast(x); while (before.size > KEEP) before.removeFirst(); return null } // the detector sleeps too
            loudest = max(x.maxOf { abs(it) }, loudest * .97f)
            val g = (.4f / max(loudest, .02f)).coerceIn(1f, 8f) // a voice from the other end of the room
            vad.acceptWaveform(FloatArray(x.size) { x[it] * g })
            while (!vad.empty()) vad.pop()
            val voice = vad.isSpeechDetected()
            if (voice) { told = false; spoke = true }
            quiet = if (voice) 0f else quiet + x.size / RATE.toFloat()
            if (now.isEmpty() && voice) now.addAll(before)
            if (now.isNotEmpty() || voice) now.add(x)
            before.addLast(x); while (before.size > KEEP) before.removeFirst()
            if (now.isEmpty()) return null
            val end = quiet >= PAUSE - .01f; val full = long() >= (if (more) 8f else WINDOW) - .01f
            val early = !end && !full && !more && !told && quiet >= EARLY - .01f
            if (!end && !full && !early) return null
            val sound = FloatArray(now.sumOf { it.size }).also { all -> var at = 0; for (p in now) { p.copyInto(all, at); at += p.size } }
            if (early) { told = true; return sound to false }
            val finished = end || more
            pending = if (finished) null else sound.copyOfRange(sound.size - (RATE * OVER).toInt(), sound.size)
            now = pending?.let { mutableListOf(sound) } ?: mutableListOf()
            more = false
            return sound to finished
        }
    }

    companion object {
        private const val RATE = 16_000
        private const val STEP = 1600
        private const val KEEP = 8
        private const val EARLY = .3f
        private const val PAUSE = .5f
        private const val WINDOW = 3f
        private const val OVER = 2.4f
        private const val QUIET = .0015f
        private const val CHANNEL = "wake"
        private const val CALL = "woke"
        private const val OFF = "off"
        const val WAITS = "waits"
        const val READIES = "readies"
        const val BYTES = 102_261_698L
        private const val FROM = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-fast-conformer-ctc-be-de-en-es-fr-hr-it-pl-ru-uk-20k-int8.tar.bz2"
        private const val SUM = "2116eebbfc923ee3332a244e8c933ccc1b7e6783070f7bf842d0b5fc64f6ae33"
        private val FILES = mapOf("model.int8.onnx" to 132_445_134L, "tokens.txt" to 24_057L)

        /** "" when it does not listen, [WAITS], [READIES], or what went wrong. */
        @Volatile var state = ""
        /** What was said after the phrase. Kept here and not in the intent: another app could write anything there. */
        @Volatile var said: String? = null
        @Volatile private var until = 0L
        /** The microphone is needed for something else for so many milliseconds; a new call may also shorten it. */
        fun hold(ms: Long) { until = SystemClock.elapsedRealtime() + ms }

        /** Changes with the phrase: the service then begins anew. */
        @Volatile private var changed = 0
        private fun file(context: Context) = context.noBackupFilesDir.resolve("phrase.json")
        /** The phrase was recorded by the person, not written. */
        fun own(context: Context) = kept(context).getBoolean("own", false) && file(context).exists()
        fun recorded(context: Context) = file(context).exists()
        private fun takes(context: Context) = Sounds.unpack(file(context).readText())
        fun ready(context: Context) = own(context) || able && here(context)
        fun choose(context: Context, own: Boolean) { kept(context).edit { putBoolean("own", own) }; changed++ }

        @Volatile private var taking = 0
        fun enoughTaking() { taking++; hold(1000); synchronized(words) { words.clear() } }
        private val words = mutableListOf<FloatArray>()
        /**
         * The person says the phrase once; [level] hears how loud it is. "got", "done" after the last time, "short", "long", "unlike"
         * (another phrase than the first time), "silent", "stopped". It works after the first time already, the others make it surer.
         */
        fun take(context: Context, first: Boolean, level: (Any) -> Unit): String {
            val mine = ++taking
            hold(20_000)
            val mic = open() ?: run { Thread.sleep(600); open() } ?: throw Refused("Мікрофон зайнятий іншою програмою")
            try {
                val taker = Sounds.Taker(); val raw = ShortArray(STEP); val end = SystemClock.elapsedRealtime() + 12_000
                while (taking == mine) {
                    if (SystemClock.elapsedRealtime() > end) return "silent"
                    val n = mic.read(raw, 0, STEP)
                    if (n <= 0) throw Refused("Мікрофон не дає звуку. Спробуй ще раз")
                    val x = FloatArray(n) { raw[it] / 32768f }
                    level(sqrt(x.fold(0f) { a, v -> a + v * v } / n).toDouble())
                    val word = taker.add(x) ?: continue
                    if (word.size > Sounds.LONGEST * RATE) return "long"
                    if (word.size < Sounds.SHORTEST * RATE) return "short"
                    if (taking != mine) break
                    return synchronized(words) {
                        if (first) words.clear()
                        if (words.isNotEmpty() && Sounds.apart(Sounds.even(Sounds.outline(words[0]).asList()), Sounds.even(Sounds.outline(word).asList())) > Sounds.UNLIKE) return "unlike"
                        words += word
                        val part = File(context.noBackupFilesDir, "phrase.part")
                        part.writeText(Sounds.pack(words.flatMap { listOf(Sounds.outline(it), Sounds.outline(Sounds.echo(it))) }))
                        if (!part.renameTo(file(context))) throw IOException("На телефоні закінчилось місце")
                        choose(context, true)
                        if (words.size < Sounds.TAKES) "got" else { words.clear(); "done" }
                    }
                }
                return "stopped"
            } finally { mic.stop(); mic.release(); if (taking == mine) hold(1500) }
        }

        @SuppressLint("MissingPermission") // asked before
        private fun open(): AudioRecord? {
        val size = max(AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), RATE * 2 * 2) // two seconds wait here while a piece is read
        val m = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size)
        if (m.state != AudioRecord.STATE_INITIALIZED) { m.release(); return null }
        m.startRecording()
        return m
    }

        /** The recognizer is built for 64-bit phones only; there are almost no others with Android 10. */
        val able get() = Build.SUPPORTED_64_BIT_ABIS.isNotEmpty()

        private fun kept(context: Context) = context.getSharedPreferences("wake", Context.MODE_PRIVATE)
        fun on(context: Context) = kept(context).getBoolean("on", false)
        fun plug(context: Context) = kept(context).getBoolean("plug", false)
        fun phrase(context: Context) = kept(context).getString("phrase", null) ?: WakePhrase.FIRST
        fun set(context: Context, on: Boolean? = null, plug: Boolean? = null, phrase: String? = null) = kept(context).edit { on?.let { putBoolean("on", it) }; plug?.let { putBoolean("plug", it) }; phrase?.let { putString("phrase", it); putBoolean("own", false); changed++ } }

        private fun folder(context: Context) = context.noBackupFilesDir.resolve("wake")
        fun here(context: Context) = FILES.all { (n, size) -> File(folder(context), n).length() == size }

        fun view(context: Context): JSONObject = JSONObject().put("able", able).put("on", on(context)).put("plug", plug(context)).put("phrase", phrase(context)).put("here", here(context)).put("own", own(context)).put("recorded", recorded(context))
            .put("state", state).put("over", Settings.canDrawOverlays(context)).put("size", BYTES)

        /** The recognizer comes once, 98 MB, and is checked before it is used. */
        @Synchronized fun fetch(context: Context, net: Net, part: (Any) -> Unit) {
            if (here(context)) return
            val to = folder(context).apply { mkdirs() }; val file = File(to, "model.tar.bz2")
            try {
                if (to.usableSpace < 300_000_000L) throw Refused("Потрібно 300 МБ вільного місця")
                if (net.download(listOf(FROM), BYTES, file) { part(it * .9) } != SUM) throw Refused("Файл завантажився пошкодженим. Спробуй ще раз")
                BZip2InputStream(file.inputStream().buffered(1 shl 16), false).buffered(1 shl 16).use { unpack(it, to) }
                if (!here(context)) throw IOException("Архів розпізнавача не розпакувався")
                part(1.0)
            } finally { file.delete() }
        }

        /** The two files out of a tar: a header of 512 bytes with the name and the size, then the file, filled up to 512. */
        fun unpack(from: java.io.InputStream, to: File, names: Set<String> = FILES.keys) {
            val head = ByteArray(512); val buf = ByteArray(1 shl 16)
            fun full(b: ByteArray, n: Int): Boolean { var at = 0; while (at < n) { val r = from.read(b, at, n - at); if (r < 0) return false; at += r }; return true }
            while (full(head, 512) && head[0] != 0.toByte()) {
                val name = String(head, 0, 100).substringBefore('\u0000').substringAfterLast('/')
                val size = String(head, 124, 12).trim { it <= ' ' }.ifEmpty { "0" }.toLong(8)
                val out = if (name in names && head[156] != '5'.code.toByte()) File(to, "$name.part") else null
                val o = out?.outputStream()
                var left = (size + 511) / 512 * 512; var mine = size
                try { while (left > 0) { val n = min(left, buf.size.toLong()).toInt(); if (!full(buf, n)) throw IOException("Архів обірвався"); o?.write(buf, 0, min(mine, n.toLong()).toInt()); mine -= min(mine, n.toLong()); left -= n } } finally { o?.close() }
                if (out != null && !out.renameTo(File(to, name))) throw IOException("На телефоні закінчилось місце")
            }
        }

        /** Only from the open app: Android gives the microphone to nobody else. */
        fun start(context: Context) {
            if (!on(context) || !ready(context) || ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
            try { context.startForegroundService(Intent(context, WakeEar::class.java)) } catch (_: IllegalStateException) { } catch (_: SecurityException) { }
        }
        fun stop(context: Context) { context.stopService(Intent(context, WakeEar::class.java)); state = "" }

        /** After a restart of the phone or an update of the app. */
        fun sleeping(context: Context) { if (on(context)) Notice.show(context, "wake", "ask", if (own(context)) context.getString(R.string.asleep_own) else context.getString(R.string.asleep, phrase(context)), context.getString(R.string.asleep_text), "home") }

        fun locked(context: Context) = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked
    }
}
