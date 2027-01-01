package app.skynet.phone

import org.json.JSONArray
import org.json.JSONObject
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

typealias Rows = Array<FloatArray>

/**
 * The phrase by its sound: what is heard now is compared with how the person said it when it was recorded. No model and no download; one
 * word, a name or another language will do. The recording is not kept, only its outline: twelve numbers for every hundredth of a second
 * (mel cepstrum), and two outlines are laid over each other with time warping. The same as skynet_core/ears/sounds.py on the computer
 * (WakeTest holds them together); here the takes also get a copy with an echo, for a phone that lies across the room.
 */
object Sounds {
    const val RATE = 16_000
    const val HOP = 160
    const val TAKES = 3
    const val SHORTEST = .3f
    const val LONGEST = 4f
    const val UNLIKE = .76
    private const val WIN = 400
    private const val FFT = 512
    private const val BANDS = 26
    private const val KEPT = 12
    private val PACES = doubleArrayOf(.8, 1.0, 1.25)
    private const val EVERY = 8
    private const val LIVELY = 4f
    private const val STILL = 1e-5f
    private const val LOWEST = 1e-4f

    private val edges = IntArray(BANDS + 2).also { at ->
        val a = 2595 * log10(1 + 80.0 / 700); val b = 2595 * log10(1 + 7200.0 / 700)
        for (i in at.indices) at[i] = floor((FFT + 1) * 700 * (10.0.pow((a + (b - a) * i / (BANDS + 1)) / 2595) - 1) / RATE).toInt()
    }
    private val turn = Array(KEPT) { k -> DoubleArray(BANDS) { cos(PI * (k + 1) * (it + .5) / BANDS) } }
    private val shape = DoubleArray(WIN) { .54 - .46 * cos(2 * PI * it / (WIN - 1)) }
    private val cosines = DoubleArray(FFT / 2) { cos(2 * PI * it / FFT) }
    private val sines = DoubleArray(FFT / 2) { -sin(2 * PI * it / FFT) }

    private fun room(was: Float, now: Float, rise: Float) = if (now < STILL) was else max(LOWEST, min(now, was * rise))

    private fun fft(re: DoubleArray, im: DoubleArray) {
        var j = 0
        for (i in 1 until FFT) { var bit = FFT shr 1; while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }; j = j or bit; if (i < j) { val t = re[i]; re[i] = re[j]; re[j] = t } } // the input is real
        var size = 2
        while (size <= FFT) {
            val half = size / 2; val step = FFT / size
            for (at in 0 until FFT step size) for (k in 0 until half) {
                val c = cosines[k * step]; val s = sines[k * step]; val p = at + k; val q = p + half
                val x = re[q] * c - im[q] * s; val y = re[q] * s + im[q] * c
                re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y
            }
            size *= 2
        }
    }

    /** KEPT numbers for every HOP samples. */
    fun outline(x: FloatArray): Rows {
        val re = DoubleArray(FFT); val im = DoubleArray(FFT); val band = DoubleArray(BANDS)
        return Array(max(0, (x.size - WIN) / HOP + if (x.size < WIN) 0 else 1)) { n ->
            re.fill(0.0); im.fill(0.0)
            for (i in 0 until WIN) { val k = n * HOP + i; re[i] = (if (k == 0) 0.0 else x[k] - .97 * x[k - 1]) * shape[i] }
            fft(re, im)
            for (b in 0 until BANDS) {
                val l = edges[b]; val m = edges[b + 1]; val r = edges[b + 2]; var sum = 0.0
                for (f in l until r) sum += (re[f] * re[f] + im[f] * im[f]) * if (f < m) (f - l).toDouble() / max(1, m - l) else (r - f).toDouble() / max(1, r - m)
                band[b] = ln(sum + 1e-7)
            }
            FloatArray(KEPT) { k -> var sum = 0.0; for (b in 0 until BANDS) sum += band[b] * turn[k][b]; sum.toFloat() }
        }
    }

    /** Without the colour of the microphone and the room, and with how the sound moves. */
    fun even(rows: List<FloatArray>): Rows {
        val n = rows.size; val out = Array(n) { FloatArray(KEPT * 2) }
        if (n < 2) return out
        for (k in 0 until KEPT) {
            var mean = 0.0; for (r in rows) mean += r[k]; mean /= n
            var dev = 0.0; for (r in rows) dev += (r[k] - mean) * (r[k] - mean); dev = sqrt(dev / n) + 1e-3
            for (i in 0 until n) out[i][k] = ((rows[i][k] - mean) / dev).toFloat()
        }
        var mean = 0.0; var all = 0.0
        for (i in 0 until n) for (k in 0 until KEPT) {
            val d = if (i == 0) out[1][k] - out[0][k] else if (i == n - 1) out[i][k] - out[i - 1][k] else (out[i + 1][k] - out[i - 1][k]) / 2
            out[i][KEPT + k] = d; mean += d; all += d * d
        }
        mean /= n * KEPT; val by = (.5 / (sqrt(max(0.0, all / (n * KEPT) - mean * mean)) + 1e-3)).toFloat()
        for (r in out) for (k in KEPT until KEPT * 2) r[k] *= by
        return out
    }

    /** How far two even() outlines are, whole against whole: about 0.5 for the same words, 0.8 for others. */
    fun apart(a: Rows, b: Rows): Double {
        if (a.isEmpty() || b.isEmpty()) return 9.0
        val width = a[0].size; val k = b.size
        fun far(x: FloatArray, y: FloatArray): Double { var s = 0f; for (i in 0 until width) { val d = x[i] - y[i]; s += d * d }; return sqrt(s.toDouble() / width) }
        var best = DoubleArray(k) { if (it < 4) far(a[0], b[it]) else Double.POSITIVE_INFINITY } // the edges of a word are never exact
        for (i in 1 until a.size) {
            val next = DoubleArray(k)
            for (j in 0 until k) {
                var s = best[j]; if (j > 0) s = min(s, best[j - 1]); if (j > 1) s = min(s, best[j - 2])
                val d = if (s.isInfinite() && !(i < 4 && j == 0)) 0.0 else far(a[i], b[j])
                next[j] = s + d
                if (i < 4 && j == 0) next[0] = min(next[0], d)
            }
            best = next
        }
        var end = Double.POSITIVE_INFINITY; for (j in max(0, k - 4) until k) end = min(end, best[j])
        return end / a.size
    }

    /** Without the silence around the words. */
    fun voiced(x: FloatArray): FloatArray {
        val n = RATE / 100
        if (x.size < n * 10) return x
        val e = loudness(x, n); val limit = max(1e-4f, quantile(e, .97f) * .08f)
        val a = e.indexOfFirst { it > limit }; if (a < 0) return FloatArray(0)
        return x.copyOfRange(a * n, (e.indexOfLast { it > limit } + 1) * n)
    }
    private fun loudness(x: FloatArray, n: Int) = FloatArray(x.size / n) { i -> var s = 0f; for (k in i * n until (i + 1) * n) s += x[k] * x[k]; sqrt(s / n) }
    private fun quantile(x: FloatArray, q: Float): Float { val s = x.sortedArray(); val at = q * (s.size - 1); val i = at.toInt(); return s[i] + (s[min(i + 1, s.size - 1)] - s[i]) * (at - i) }

    /** The same words as they sound from the other end of a room. */
    fun echo(x: FloatArray, dice: Random = Random(7)): FloatArray {
        val h = FloatArray((.35 * RATE).toInt()) { (dice.nextGaussian() * exp(-it / (.07 * RATE))).toFloat() }; h[0] = 6f
        val y = FloatArray(x.size + 1600)
        for (i in x.indices) { val v = x[i]; if (v != 0f) for (k in 0 until min(h.size, y.size - i)) y[i + k] += v * h[k] }
        val top = max(1e-6f, y.maxOf { abs(it) })
        return FloatArray(y.size) { y[it] / top * .12f + (dice.nextGaussian() * .002).toFloat() }
    }

    fun pack(takes: List<Rows>) = JSONArray(takes.map { t -> JSONArray(t.map { r -> JSONArray(r.map { Math.round(it * 1000) / 1000.0 }) }) }).toString()
    fun unpack(text: String): List<Rows> = JSONArray(text).let { all -> List(all.length()) { i -> all.getJSONArray(i).let { t -> Array(t.length()) { j -> t.getJSONArray(j).let { r -> FloatArray(r.length()) { r.getDouble(it).toFloat() } } } } } }

    /** heard(x) is fed with the sound as it comes and is true once, right when the phrase has been said. */
    class Matcher(takes: List<Rows>) {
        private val takes = takes.map { it.size to even(it.asList()) }
        /** Closer than this is the phrase: .60 for one of half a second, .68 for a second and a half. */
        val near = .60 + .08 * ((takes.sumOf { it.size }.toDouble() / takes.size * HOP / RATE) - .5).coerceIn(0.0, 1.0)
        private val keep = (takes.maxOf { it.size } * 1.25).toInt() + 20
        private val rows = ArrayDeque<FloatArray>(); private val loud = ArrayDeque<Float>()
        private var tail = FloatArray(0); private var floor = 1e-3f; private var n = 0; private var rest = 0
        var last = 9.0; private set

        fun heard(x: FloatArray): Boolean {
            val y = tail + x; val fresh = outline(y); var hit = false
            for ((i, row) in fresh.withIndex()) {
                var s = 0f; for (k in i * HOP until i * HOP + WIN) s += y[k] * y[k]
                val e = sqrt(s / WIN)
                floor = room(floor, e, 1.003f)
                rows.addLast(row); loud.addLast(e / floor); if (rows.size > keep) { rows.removeFirst(); loud.removeFirst() }
                n++; rest--
                if (n % EVERY == 0 && rest <= 0 && now()) { rest = keep; hit = true }
            }
            tail = y.copyOfRange(fresh.size * HOP, y.size)
            return hit
        }

        private fun now(): Boolean {
            val on = loud.indexOfLast { it > LIVELY }
            if (on < 0 || loud.size - on > 25) return false // nothing was said a moment ago
            last = 9.0
            for ((size, take) in takes) for (pace in PACES) {
                val from = on + 1 - (size * pace).toInt()
                if (from < 0 || (from..on).count { loud[it] > LIVELY } <= .4 * (on + 1 - from)) continue
                last = min(last, apart(take, even(rows.subList(from, on + 1))))
            }
            return last < near
        }
    }

    /** One saying of the phrase out of the microphone: louder than the room, not a click, until a pause. */
    class Taker {
        private val before = ArrayDeque<FloatArray>(); private var now = mutableListOf<FloatArray>()
        private var floor = 1e-3f; private var quiet = 0f
        /** The sound of the words; null while there is nothing yet. Too long a speech comes as it is, longer than LONGEST. */
        fun add(x: FloatArray): FloatArray? {
            val e = loudness(x, HOP)
            floor = room(floor, quantile(e, .2f), 1.03f)
            val voice = e.count { it > LIVELY * floor } >= max(2, e.size / 4)
            quiet = if (voice) 0f else quiet + x.size / RATE.toFloat()
            if (now.isEmpty() && !voice) { before.addLast(x); if (before.size > 6) before.removeFirst(); return null }
            if (now.isEmpty()) now.addAll(before)
            now.add(x)
            val size = now.sumOf { it.size }
            if (quiet < .59f && size < (LONGEST + 1) * RATE) return null
            val all = FloatArray(size); var at = 0; for (p in now) { p.copyInto(all, at); at += p.size }
            now = mutableListOf(); before.clear()
            return if (quiet < .59f) all else voiced(all)
        }
    }
}
