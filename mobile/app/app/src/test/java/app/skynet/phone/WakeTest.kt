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
