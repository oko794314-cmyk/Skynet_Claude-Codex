package app.skynet.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.InputStream

class TextTest {
    @Test fun streamedLettersAreNeverCut() {
        val text = "Привіт, 😀 світе 🌙".repeat(700)
        val slow = object : InputStream() { // one byte at a time, the worst a network can do
            private val from = text.toByteArray().inputStream()
            override fun read() = from.read()
            override fun read(b: ByteArray, off: Int, len: Int) = from.read(b, off, 1)
        }
        val got = mutableListOf<String>()
        Net.pieces(slow) { got += it }
        assertEquals(text, got.joinToString(""))
        assertTrue(got.none { it.last().isHighSurrogate() || it.first().isLowSurrogate() })
    }

    @Test fun longSpeechIsSaidInParts() {
        val parts = Voice.sentences("Раз. Два! " + "а".repeat(1300) + "\n Три?", 600)
        assertEquals(listOf("Раз. Два!", "а".repeat(600), "а".repeat(600)), parts.take(3))
        assertTrue(parts.all { it.length <= 600 } && parts.last().endsWith("Три?"))
    }
}
