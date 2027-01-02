package app.skynet.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WakeTest {
    @Test fun thePhraseAndWhatFollows() {
        assertEquals("", WakePhrase.after("Скайнет, прокидайся.", WakePhrase.FIRST))
        assertEquals("", WakePhrase.after("Канет прокидася", WakePhrase.FIRST))
        assertEquals("відкрий ютуб", WakePhrase.after("Скайнет, прокидайся, відкрий ютуб", WakePhrase.FIRST))
        assertEquals("", WakePhrase.after("Hey, Skynet", "Гей, Скайнет"))
        for (t in listOf("Прокидайся", "Не прокидайся так рано у вихідний", "Прокидайся, вже ранок", "Скайнет хороша програма", "", "Сьогодні ввечері буде дощ")) assertNull(t, WakePhrase.after(t, WakePhrase.FIRST))
        assertTrue(WakePhrase.fits("Доброго вечора, друже") && !WakePhrase.fits("Гей") && !WakePhrase.fits("Прокидайся"))
    }

    /** What the recognizer really heard from the synthetic voices, and the answers of mobile/check/wake.py. */
    @Test fun sameAnswersAsTheMeasurement() {
        val lines = javaClass.getResource("/wake.tsv")!!.readText().lines().filter(String::isNotEmpty)
        val other = lines.filter { val (yes, phrase, said) = it.split('\t', limit = 3); (WakePhrase.after(said, phrase) != null) != (yes == "1") }
        assertTrue(lines.size > 500)
        assertTrue(other.take(8).joinToString("\n"), other.isEmpty())
    }

    private fun raw(name: String) = javaClass.getResourceAsStream("/$name")!!.readBytes().let { b -> FloatArray(b.size / 2) { ((b[it * 2].toInt() and 255) or (b[it * 2 + 1].toInt() shl 8)) / 32768f } }
    private fun hits(m: Sounds.Matcher, x: FloatArray) = (0..x.size - 1600 step 1600).count { m.heard(x.copyOfRange(it, it + 1600)) }

    /** The numbers are what skynet_core/ears/sounds.py says about the same three recordings of a synthetic voice. */
    @Test fun theSoundOfAPhraseAsOnTheComputer() {
        val want = javaClass.getResource("/sounds.txt")!!.readText().trim().split(' ').map(String::toDouble)
        val (a, b, c) = listOf("say1.raw", "say2.raw", "other.raw").map(::raw)
        val take = Sounds.outline(Sounds.voiced(a)); val even = Sounds.even(take.asList())
        assertEquals(want[5].toInt(), take.size)
        assertEquals(want[0], Sounds.apart(even, Sounds.even(Sounds.outline(Sounds.voiced(b)).take(44))), .003)
        assertEquals(want[1], Sounds.apart(even, Sounds.even(Sounds.outline(Sounds.voiced(c)).take(44))), .003)
        assertEquals(want[4], Sounds.Matcher(listOf(take)).near, .001)
        val kept = Sounds.unpack(Sounds.pack(listOf(take, Sounds.outline(Sounds.echo(Sounds.voiced(a))))))
        assertEquals(2, kept.size)
        assertEquals(1, hits(Sounds.Matcher(kept), b))
        assertEquals(0, hits(Sounds.Matcher(kept), c))
    }

    @Test fun oneSayingOutOfTheMicrophone() {
        val room = { n: Int -> FloatArray(n) { .0004f * (it % 3 - 1) } }
        val x = raw("say1.raw") + room(16_000); val t = Sounds.Taker()
        val got = (0..x.size - 1600 step 1600).mapNotNull { t.add(x.copyOfRange(it, it + 1600)) }
        assertEquals(1, got.size)
        assertTrue("${got[0].size}", got[0].size in 4800..20_000)
        val quiet = Sounds.Taker(); assertTrue((0 until 50).all { quiet.add(room(1600)) == null })
    }

    @Test fun twoFilesOutOfTheArchive() {
        val to = java.nio.file.Files.createTempDirectory("wake").toFile()
        val out = java.io.ByteArrayOutputStream()
        for ((name, body) in listOf("m/readme" to "x".repeat(700), "m/tokens.txt" to "a 0\nb 1\n", "m/model.int8.onnx" to "z".repeat(1024))) {
            val head = ByteArray(512)
            name.toByteArray().copyInto(head)
            java.lang.Long.toOctalString(body.length.toLong()).padStart(11, '0').toByteArray().copyInto(head, 124)
            head[156] = '0'.code.toByte()
            out.write(head); out.write(body.toByteArray().copyOf((body.length + 511) / 512 * 512))
        }
        out.write(ByteArray(1024))
        WakeEar.unpack(out.toByteArray().inputStream(), to)
        assertEquals("a 0\nb 1\n", to.resolve("tokens.txt").readText())
        assertEquals(1024L, to.resolve("model.int8.onnx").length())
        assertEquals(2, to.list()!!.size)
        to.deleteRecursively()
    }
}
