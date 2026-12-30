package app.skynet.phone

import android.app.NotificationManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException

/** What needs a real Android: the hardware key and the alarms. gradlew connectedDebugAndroidTest */
@RunWith(AndroidJUnit4::class)
class PhoneTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun vaultOpensOnlyWhatItClosed() {
        val said = JSONObject().put("token", "дуже таємно 😀").toString()
        Vault(context).write(said)
        assertEquals(said, Vault(context).read())
        val file = File(context.noBackupFilesDir, "vault")
        val raw = file.readBytes()
        assertFalse(String(raw).contains("token"))
        raw[raw.size - 1] = (raw.last() + 1).toByte()
        file.writeBytes(raw)
        assertEquals("", Vault(context).read())
        file.delete()
    }

    @Test fun hardwareKeyIsTheSameAndSigns() {
        val a = Hardware.prove("skynet|test|", 1)
        val b = Hardware.prove("skynet|test|", 2)
        assertEquals(a.getString("id"), b.getString("id"))
        val pub = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(android.util.Base64.decode(b.getString("pub"), 0)))
        assertEquals(true, java.security.Signature.getInstance("SHA256withECDSA").run { initVerify(pub); update("skynet|test|2".toByteArray()); verify(android.util.Base64.decode(b.getString("sig"), 0)) })
    }

    @Test fun plainHttpIsRefused() {
        assertThrows(IOException::class.java) { Net().ask(JSONObject().put("url", "http://example.com")) }
    }

    @Test fun reminderRingsWhileTheAppIsClosed() {
        val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        ui.grantRuntimePermission(context.packageName, "android.permission.POST_NOTIFICATIONS")
        val at = System.currentTimeMillis() + 5_000
        Reminders.keep(context, JSONArray().put(JSONObject().put("id", "t|1").put("at", at).put("title", "подзвонити мамі").put("text", "Нагадування")))
        val shade = context.getSystemService(NotificationManager::class.java)
        var found = shade.activeNotifications.firstOrNull { it.tag == "say:t|1" }
        while (found == null && System.currentTimeMillis() < at + 60_000) { Thread.sleep(500); found = shade.activeNotifications.firstOrNull { it.tag == "say:t|1" } }
        assertNotNull(found)
        assertEquals("подзвонити мамі", found!!.notification.extras.getString("android.title"))
        shade.cancelAll()
        Reminders.keep(context, JSONArray())
    }
}
