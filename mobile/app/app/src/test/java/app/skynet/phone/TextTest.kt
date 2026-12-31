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
        assertTrue(Updates.ours("https://github.com/oko794314-cmyk/skynet-releases/releases/download/v1.0.3/Skynet.apk"))
        listOf("https://github.com/evil/skynet-releases/releases/download/v1/a.apk", "https://github.com/oko794314-cmyk/skynet-releases/releases/download/../../../../evil/a.apk").forEach { assertTrue(it, !Updates.ours(it)) }
        val all = """{"version":"1.0.3","apk":{}}"""; val early = """{"version":"1.0.4","apk":{}}"""
        assertEquals(early, Updates.pick(all, early)); assertEquals(early, Updates.pick(null, early)); assertEquals(all, Updates.pick(all, null)); assertEquals(all, Updates.pick(all, "<html>"))
        assertEquals(all, Updates.pick(all, """{"version":"1.0.9","exe":{}}""")); assertEquals(early, Updates.pick(early, all))
        assertTrue(Updates.newer("1.0.1", "1.0.0") && Updates.newer("v1.10.0", "1.9.9") && Updates.newer("2", "1.9"))
        assertTrue(!Updates.newer("1.0", "1.0.0") && !Updates.newer("", "1.0.0") && !Updates.newer("next", "1.0.0"))
        assertEquals("1.1", Updates.nice("1.1.0")); assertEquals("1.1.2", Updates.nice("1.1.2"))
    }

    @Test fun theAlarmFindsItsNextDay() {
        val zone = java.time.ZoneId.of("Europe/Kyiv")
        fun at(text: String) = java.time.LocalDateTime.parse(text).atZone(zone)
        val thursday = at("2026-12-31T08:00:00")
        assertEquals(at("2026-12-31T09:30:00"), Alarms.next("09:30", emptySet(), thursday))
        assertEquals(at("2027-01-01T07:30:00"), Alarms.next("07:30", emptySet(), thursday))
        assertEquals(at("2027-01-01T08:00:00"), Alarms.next("08:00", emptySet(), thursday)) // this very minute has rung already
        assertEquals(at("2027-01-04T07:30:00"), Alarms.next("07:30", setOf(0, 1), thursday))
        assertEquals(at("2027-01-07T07:30:00"), Alarms.next("07:30", setOf(3), thursday)) // only Thursdays: in a week
        assertEquals(7, Alarms.next("07:30", emptySet(), at("2027-03-27T22:00:00")).hour) // the clocks go forward that night
    }

    @Test fun longSpeechIsSaidInParts() {
        val parts = Voice.sentences("Раз. Два! " + "а".repeat(1300) + "\n Три?", 600)
        assertEquals(listOf("Раз. Два!", "а".repeat(600), "а".repeat(600)), parts.take(3))
        assertTrue(parts.all { it.length <= 600 } && parts.last().endsWith("Три?"))
    }
}
