package app.skynet.phone

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.util.AttributeSet
import com.journeyapps.barcodescanner.ViewfinderView
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin

/** What lies over the camera: a dark veil with a window, a warm ray going up and down, and the mascot looking in from above. */
class ScanFrame(context: Context, attrs: AttributeSet) : ViewfinderView(context, attrs) {
    private val dp = resources.displayMetrics.density
    private val peach = context.getColor(R.color.peach)
    private val clear = peach and 0xFFFFFF
    private val still = !ValueAnimator.areAnimatorsEnabled()
    private val started = SystemClock.uptimeMillis()
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val hole = Path()
    private val stroke = Path()
    private val box = RectF()
    private val move = Matrix()
    private val ray = LinearGradient(0f, 0f, 0f, 1f, clear, clear or (0x66 shl 24), Shader.TileMode.CLAMP)
    private val beam = LinearGradient(0f, 0f, 1f, 0f, intArrayOf(clear, peach, 0xFFFFF1E2.toInt(), peach, clear), null, Shader.TileMode.CLAMP)
    private val halo = RadialGradient(0f, 0f, 1f, clear or (0x44 shl 24), clear, Shader.TileMode.CLAMP)
    private val tick = Path().apply { moveTo(-15f, 1f); lineTo(-4f, 12f); lineTo(17f, -11f) }
    private val tickLength = PathMeasure(tick, false).length

    /** The frames of the sign-in screen (desktop/ui/v2/tabs/peek.js), 6 in a row. */
    private val mascot: Bitmap? = runCatching { context.assets.open("www/peek.webp").use(BitmapFactory::decodeStream) }.getOrNull()
    private val from = Rect()
    private val to = RectF()

    private var code: Bitmap? = null
    private var foundAt = 0L

    /** The code is read. [then] is called when the animation has been seen. */
    fun found(picture: Bitmap?, then: () -> Unit) {
        code = picture
        foundAt = SystemClock.uptimeMillis()
        invalidate()
        postDelayed(then, if (still) 250 else 900)
    }

    override fun onDraw(canvas: Canvas) {
        refreshSizes()
        val side = framingRect?.width()?.toFloat() ?: (264 * dp)
        val now = SystemClock.uptimeMillis()
        draw(canvas, side, if (still) 1400 else now - started, if (foundAt == 0L) -1 else if (still) 900 else now - foundAt)
        if (!still) postInvalidateOnAnimation()
    }

    /** [t] is the time since the start, [won] since the code was read (-1: not yet), both in ms. */
    fun draw(canvas: Canvas, side: Float, t: Long, won: Long) {
        val cx = width / 2f
        val cy = height / 2f
        val done = ease(won / 260f)
        val open = spring(t / 620f)
        val half = side / 2 * (.72f + .28f * open) * (1 - .06f * sin(done * PI.toFloat()))
        box.set(cx - half, cy - half, cx + half, cy + half)
        val round = 34 * dp

        // the mascot stands behind the window's upper edge
        if (won >= 0) code?.let { fill.alpha = 255; canvas.save(); clip(canvas, round); canvas.drawBitmap(it, null, box, fill); canvas.restore() }
        hole.rewind(); hole.fillType = Path.FillType.EVEN_ODD
        hole.addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW); hole.addRoundRect(box, round, round, Path.Direction.CW)
        fill.color = 0xD916110E.toInt()
        canvas.drawPath(hole, fill)
        halo(canvas, cx, cy, half * 1.9f, if (won < 0) 1f else 1f + done)
        mascot(canvas, cx, t, won, open)

        canvas.save()
        clip(canvas, round)
        if (won < 0) ray(canvas, half, t) else { fill.color = 0x16110E or ((0xB0 * done).toInt() shl 24); canvas.drawRect(box, fill) }
        canvas.restore()

        corners(canvas, round, half, t, done)
        if (won >= 0) tick(canvas, cx, cy, won)
    }

    private fun clip(canvas: Canvas, round: Float) { stroke.rewind(); stroke.addRoundRect(box, round, round, Path.Direction.CW); canvas.clipPath(stroke) }

    private fun halo(canvas: Canvas, x: Float, y: Float, r: Float, power: Float) {
        canvas.save(); canvas.clipOutRect(box.left + 12 * dp, box.top + 12 * dp, box.right - 12 * dp, box.bottom - 12 * dp)
        move.setScale(r, r); move.postTranslate(x, y); halo.setLocalMatrix(move)
        fill.color = -1; fill.alpha = min(255f, 130 * power).toInt(); fill.shader = halo; canvas.drawCircle(x, y, r, fill); fill.shader = null
        canvas.restore()
    }

    /** The ray slows down at the edges and drags a light trail behind it. */
    private fun ray(canvas: Canvas, half: Float, t: Long) {
        val k = t / 1500f
        val y = box.centerY() - cos(k * PI.toFloat()) * (half - 16 * dp)
        val down = sin(k * PI.toFloat())
        val trail = 92 * dp * -down
        move.setScale(1f, -trail); move.postTranslate(0f, y + trail); ray.setLocalMatrix(move)
        fill.color = -1; fill.shader = ray; canvas.drawRect(box.left, min(y, y + trail), box.right, maxOf(y, y + trail), fill)
        move.setScale(box.width(), 1f); move.postTranslate(box.left, 0f); beam.setLocalMatrix(move)
        fill.shader = beam; fill.alpha = 70; canvas.drawRoundRect(box.left, y - 5 * dp, box.right, y + 5 * dp, 5 * dp, 5 * dp, fill)
        fill.alpha = 255; canvas.drawRoundRect(box.left, y - 1.4f * dp, box.right, y + 1.4f * dp, 2 * dp, 2 * dp, fill)
        fill.shader = null
        // sparks on the ray
        for (i in 0 until 7) {
            val x = box.left + box.width() * ((i * .137f + .09f + .05f * sin(k * 2 + i)) % 1f)
            fill.color = 0xFFF1E2 or ((90 + 110 * sin(k * 5 + i * 2.1f).coerceAtLeast(0f)).toInt() shl 24)
            canvas.drawCircle(x, y - down * (6 + i * 5 % 17) * dp, (1.1f + i % 3 * .5f) * dp, fill)
        }
    }

    /** Four corners that breathe; when the code is read they close into a ring around it. */
    private fun corners(canvas: Canvas, round: Float, half: Float, t: Long, done: Float) {
        val out = (7 + 2.5f * sin(t / 420f) * (1 - done)) * dp
        val r = round + out
        box.inset(-out, -out)
        val leg = 20 * dp + (half + out - r) * done
        stroke.rewind()
        for (i in 0 until 4) {
            val sx = if (i % 2 == 0) -1 else 1
            val sy = if (i < 2) -1 else 1
            val x = if (sx < 0) box.left else box.right
            val y = if (sy < 0) box.top else box.bottom
            stroke.moveTo(x, y - sy * (r + leg)); stroke.lineTo(x, y - sy * r)
            stroke.quadTo(x, y, x - sx * r, y); stroke.lineTo(x - sx * (r + leg), y)
        }
        line.color = peach; line.alpha = 60; line.strokeWidth = 11 * dp; canvas.drawPath(stroke, line)
        line.alpha = 255; line.strokeWidth = 4.5f * dp; canvas.drawPath(stroke, line)
        box.inset(out, out)
    }

    private fun mascot(canvas: Canvas, cx: Float, t: Long, won: Long, open: Float) {
        val art = mascot ?: return
        val cell = art.width / 6
        val n = when {
            won >= 0 -> 20
            t % 3900 > 3770 -> 21
            else -> (3 + 3 * sin(t / 900f)).toInt().coerceIn(0, 6)
        }
        val size = 148 * dp
        val up = 122 * dp * open + (if (won >= 0) 9 * dp * sin(min(1f, won / 420f) * PI.toFloat()) else 1.5f * dp * sin(t / 700f))
        from.set(n % 6 * cell, n / 6 * cell, (n % 6 + 1) * cell, (n / 6 + 1) * cell)
        to.set(cx - size / 2, box.top - 5 * dp - up, cx + size / 2, box.top - 5 * dp - up + size)
        canvas.save(); canvas.clipRect(0f, 0f, width.toFloat(), box.top - 6 * dp)
        fill.color = -1; canvas.drawBitmap(art, from, to, fill)
        canvas.restore()
    }

    private fun tick(canvas: Canvas, cx: Float, cy: Float, won: Long) {
        val pop = spring((won - 90) / 380f)
        if (pop <= 0) return
        val wave = ((won - 90) / 620f).coerceIn(0f, 1f)
        line.color = peach; line.alpha = (150 * (1 - wave)).toInt(); line.strokeWidth = 3 * dp; canvas.drawCircle(cx, cy, (42 + 74 * ease(wave)) * dp, line)
        fill.color = peach; canvas.drawCircle(cx, cy, 42 * dp * pop, fill)
        val part = ease((won - 240) / 260f)
        if (part <= 0) return
        stroke.rewind(); PathMeasure(tick, false).getSegment(0f, tickLength * part, stroke, true)
        move.setScale(dp * 1.15f, dp * 1.15f); move.postTranslate(cx, cy); stroke.transform(move)
        line.color = 0xFF2A1A10.toInt(); line.strokeWidth = 6.5f * dp; canvas.drawPath(stroke, line)
    }

    private fun ease(x: Float): Float { val k = x.coerceIn(0f, 1f); return 1 - (1 - k) * (1 - k) * (1 - k) }
    private fun spring(x: Float): Float = if (x <= 0) 0f else 1 - exp(-5.5f * x) * cos(7.5f * x)
}
