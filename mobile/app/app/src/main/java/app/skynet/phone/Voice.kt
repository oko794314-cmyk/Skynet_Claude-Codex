package app.skynet.phone

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** Speaks and listens with what the phone already has. All calls come from the main thread. */
class Voice(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private var mouth: TextToSpeech? = null
    private var ready: Boolean? = null
    private var turn = 0
    private var ended: (() -> Unit)? = null
    private var ear: SpeechRecognizer? = null
    private var heard: ((String) -> Unit)? = null

    fun speak(text: String, done: () -> Unit, fail: (String) -> Unit) {
        hush()
        WakeEar.hold(60_000) // it does not listen to itself
        val mine = turn
        ended = done
        val say = {
            if (mine == turn) {
                val m = mouth!!
                val language = if (text.any { it in 'а'..'я' || it in "іїєґ" }) Locale.forLanguageTag("uk-UA") else Locale.getDefault()
                if (ready != true || m.setLanguage(language) < TextToSpeech.LANG_AVAILABLE) { ended = null; fail("Немає українського голосу. Додай його: Налаштування телефона, Синтез мовлення") }
                else {
                    val parts = sentences(text, 600)
                    if (parts.isEmpty()) finish(mine)
                    parts.forEachIndexed { i, p -> m.speak(p, TextToSpeech.QUEUE_ADD, null, "$mine/${if (i == parts.lastIndex) "end" else i}") }
                }
            }
        }
        if (ready != null) return say()
        val waits = mouth != null
        if (waits) { main.postDelayed({ if (mine == turn && ready != null) say() }, 700); return }
        mouth = TextToSpeech(context) { status -> main.post { ready = status == TextToSpeech.SUCCESS; say() } }.apply {
            setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String) = Unit
                override fun onDone(id: String) { if (id.endsWith("/end")) main.post { finish(id.substringBefore('/').toInt()) } }
                @Suppress("OVERRIDE_DEPRECATION")
                override fun onError(id: String) { main.post { finish(id.substringBefore('/').toInt()) } }
            })
        }
    }

    private fun finish(which: Int) { if (which == turn) { WakeEar.hold(4000); val f = ended; ended = null; f?.invoke() } }

    /** Silence at once; whoever waited for the end of the speech is told that it is over. */
    fun hush() {
        val f = ended
        turn += 1
        ended = null
        if (ear == null) WakeEar.hold(1000)
        mouth?.stop()
        f?.invoke()
    }

    fun listen(level: (Double) -> Unit, thinking: () -> Unit, done: (String) -> Unit, fail: (String) -> Unit) {
        cancel()
        WakeEar.hold(120_000) // one microphone, and it is needed here
        if (!SpeechRecognizer.isRecognitionAvailable(context)) return fail("На телефоні немає розпізнавання мови. Встанови «Speech Services by Google»")
        val mine = SpeechRecognizer.createSpeechRecognizer(context)
        ear = mine
        heard = done
        var last = 0L
        fun over(then: () -> Unit) { if (ear === mine) { WakeEar.hold(4000); ear = null; heard = null; mine.destroy(); then() } }
        mine.setRecognitionListener(object : RecognitionListener {
            override fun onRmsChanged(db: Float) { val now = System.currentTimeMillis(); if (now - last > 60) { last = now; level(((db + 2) / 12).coerceIn(0f, 1f).toDouble()) } }
            override fun onEndOfSpeech() = thinking()
            override fun onResults(got: Bundle) { over { done(got.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()) } }
            override fun onError(code: Int) {
                over {
                    when (code) {
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> done("")
                        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> fail("Розпізнавання мови не має зв’язку. Перевір інтернет")
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> fail("Застосунку Google потрібен дозвіл на мікрофон")
                        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> fail("Телефон ще не вміє слухати українською. Додай мову в налаштуваннях голосового введення")
                        else -> fail("Не почув. Спробуй ще раз")
                    }
                }
            }
            override fun onReadyForSpeech(p: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onBufferReceived(b: ByteArray?) = Unit
            override fun onPartialResults(b: Bundle?) = Unit
            override fun onEvent(t: Int, b: Bundle?) = Unit
        })
        mine.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE, "uk-UA"))
    }

    fun stop() { ear?.stopListening() }
    fun cancel() { WakeEar.hold(1000); val f = heard; heard = null; ear?.apply { cancel(); destroy() }; ear = null; f?.invoke("") }
    fun close() { cancel(); hush(); mouth?.shutdown(); mouth = null; ready = null }

    companion object {
        /** Long texts are said sentence by sentence: Android refuses more than four thousand letters at once. */
        fun sentences(text: String, most: Int): List<String> {
            val out = mutableListOf<String>()
            for (s in text.split(Regex("(?<=[.!?…\\n])\\s+")).map(String::trim).filter(String::isNotEmpty)) {
                val last = out.lastOrNull()
                if (last != null && last.length + s.length < most) out[out.lastIndex] = "$last $s" else out += s.chunked(most)
            }
            return out
        }
    }
}
