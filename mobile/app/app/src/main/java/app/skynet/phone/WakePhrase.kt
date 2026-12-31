package app.skynet.phone

/**
 * Is the phrase there? The recognizer mishears a quick «Скайнет» («Канет, прокидайся», «Скаунет»), so letters are compared, not words,
 * and every word of the phrase has to be found in its own place: «Не прокидайся так рано» is not «Скайнет, прокидайся».
 * The numbers come from mobile/check/wake.py, which listens to synthetic voices near, far, in noise and beside a TV.
 */
object WakePhrase {
    const val FIRST = "Скайнет, прокидайся"
    private const val WHOLE = .65
    private val LATIN = "abcdefghiklmnoprstuvwyzj".zip("абцдефгхіклмнопрстувуизй").toMap()
    private val WORD = Regex("""[\p{L}\p{N}]+""")

    /** Words in Ukrainian letters: sometimes they come in Latin («Skynet»). */
    fun words(text: String) = WORD.findAll(text.lowercase().replace(Regex("[’ʼ`']"), "").replace(Regex("""\bhey\b"""), "гей").replace(Regex("""\bsky\s?net\w*"""), "скайнет"))
        .map { w -> w.value.map { LATIN[it] ?: it }.joinToString("") }.toList()

    /** A shorter one is in half of what people say. */
    fun fits(phrase: String) = words(phrase).let { it.size in 2..5 && it.sumOf(String::length) in 10..40 }

    /** null: the phrase is not there. Otherwise what was said after it, "" for nothing. */
    fun after(said: String, phrase: String): String? {
        val want = words(phrase); val have = words(said)
        val whole = want.joinToString(""); val text = have.joinToString("")
        val weakest = if (whole.length >= 15) .5 else .56
        val ends = have.runningFold(0) { a, w -> a + w.length }
        var best = 0.0; var at = -1
        for (i in 0 until have.size) for (j in i + 1..have.size) {
            val long = ends[j] - ends[i]
            if (long < whole.length * .5 || long > whole.length * 1.45) continue
            val part = text.substring(ends[i], ends[j]); val all = like(part, whole)
            if (all < WHOLE || all <= best || cut(part, want) < weakest) continue
            best = all; at = j
        }
        if (at < 0) return null
        val left = Regex("""[\p{L}\p{N}]+[’ʼ'\p{L}\p{N}]*[.,!?…]*""").findAll(said).map { it.value }.toList()
        return left.takeLast(have.size - at).joinToString(" ")
    }

    /** How well the weakest word is heard, for the best place of the cuts between words. */
    private fun cut(part: String, words: List<String>): Double {
        if (words.size == 1) return like(part, words[0])
        val near = (part.length.toDouble() * words[0].length / words.sumOf(String::length)).toInt()
        var best = 0.0
        for (c in maxOf(1, near - 3)..minOf(part.length - 1, near + 4)) best = maxOf(best, minOf(like(part.take(c), words[0]), cut(part.drop(c), words.drop(1))))
        return best
    }

    /** 1 for the same text, 0 for nothing in common: twice the letters that agree in order, by the longest pieces (Python's SequenceMatcher). */
    fun like(a: String, b: String): Double = if (a.isEmpty() && b.isEmpty()) 1.0 else 2.0 * same(a, b) / (a.length + b.length)
    private fun same(a: String, b: String): Int {
        var size = 0; var x = 0; var y = 0
        var row = IntArray(b.length + 1)
        for (i in a.indices) {
            val next = IntArray(b.length + 1)
            for (j in b.indices) if (a[i] == b[j]) { next[j + 1] = row[j] + 1; if (next[j + 1] > size) { size = next[j + 1]; x = i - size + 1; y = j - size + 1 } }
            row = next
        }
        return if (size == 0) 0 else size + same(a.take(x), b.take(y)) + same(a.drop(x + size), b.drop(y + size))
    }
}
