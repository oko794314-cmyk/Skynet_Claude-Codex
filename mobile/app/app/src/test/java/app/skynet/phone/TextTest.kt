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

    @Test fun updatesComeOnlyFromOurSite() {
        assertTrue(Updates.ours(Updates.SITE + "files/Skynet-1.0.1.apk.1"))
        listOf("https://evil.example/skynet-releases/a.apk", Updates.SITE + "../other/a.apk", Updates.SITE + "%2e%2e/a.apk", "http://oko794314-cmyk.github.io/skynet-releases/a.apk").forEach { assertTrue(it, !Updates.ours(it)) }
        assertTrue(Updates.newer("1.0.1", "1.0.0") && Updates.newer("v1.10.0", "1.9.9") && Updates.newer("2", "1.9"))
        assertTrue(!Updates.newer("1.0", "1.0.0") && !Updates.newer("", "1.0.0") && !Updates.newer("next", "1.0.0"))
        assertEquals("1.1", Updates.nice("1.1.0")); assertEquals("1.1.2", Updates.nice("1.1.2"))
    }

    @Test fun longSpeechIsSaidInParts() {
        val parts = Voice.sentences("Раз. Два! " + "а".repeat(1300) + "\n Три?", 600)
        assertEquals(listOf("Раз. Два!", "а".repeat(600), "а".repeat(600)), parts.take(3))
        assertTrue(parts.all { it.length <= 600 } && parts.last().endsWith("Три?"))
    }
}
