package app.skynet.phone

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import org.json.JSONArray
import org.json.JSONObject

/** Contacts, a call, and a message that is written but not sent: «send» is always pressed by the person in their own messenger. */
object People {
    /** [{name, phones: [{number, full, kind, main}]}]. One number written in two ways counts once. */
    fun all(context: Context): JSONArray {
        val tel = context.getSystemService(TelephonyManager::class.java)
        val land = (tel.simCountryIso.ifBlank { tel.networkCountryIso }.ifBlank { "ua" }).uppercase()
        val found = LinkedHashMap<Long, JSONObject>()
        context.contentResolver.query(Phone.CONTENT_URI, arrayOf(Phone.CONTACT_ID, Phone.DISPLAY_NAME, Phone.NUMBER, Phone.NORMALIZED_NUMBER, Phone.TYPE, Phone.LABEL, Phone.IS_SUPER_PRIMARY), null, null, Phone.DISPLAY_NAME)?.use { c ->
            while (c.moveToNext()) {
                val number = c.getString(2)?.trim().orEmpty()
                if (number.isEmpty()) continue
                val full = c.getString(3) ?: PhoneNumberUtils.formatNumberToE164(number, land) ?: ""
                val one = found.getOrPut(c.getLong(0)) { JSONObject().put("name", c.getString(1) ?: number).put("phones", JSONArray()) }
                val phones = one.getJSONArray("phones")
                val same = (0 until phones.length()).map(phones::getJSONObject).firstOrNull { digits(it.getString("number")) == digits(number) || (full.isNotEmpty() && it.getString("full") == full) }
                if (same != null) { if (c.getInt(6) != 0) same.put("main", true); continue }
                phones.put(JSONObject().put("number", number).put("full", full).put("kind", Phone.getTypeLabel(context.resources, c.getInt(4), c.getString(5)).toString().lowercase()).put("main", c.getInt(6) != 0))
            }
        }
        return JSONArray(found.values)
    }

    /** "call": it rings already. "dial": the number is on the screen, the person presses the green button. */
    fun call(from: MainActivity, number: String, may: Boolean): String {
        val direct = may && plain(number)
        val to = Uri.fromParts("tel", number, null)
        if (direct) try { from.startActivity(Intent(Intent.ACTION_CALL, to)); return "call" } catch (_: SecurityException) { } catch (_: ActivityNotFoundException) { }
        try { from.startActivity(Intent(Intent.ACTION_DIAL, to)) } catch (_: ActivityNotFoundException) { throw Refused("На цьому пристрої немає телефону") }
        return "dial"
    }

    fun message(from: MainActivity, way: String, full: String, nick: String, text: String) {
        if (way == "sms") return start(from, Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", full, null)).putExtra("sms_body", text)) ?: throw Refused("Немає програми для SMS")
        val who = if (nick.isNotEmpty()) "domain" to nick else "phone" to digits(full)
        if (who.second.isEmpty()) throw Refused("У цього контакту немає номера для Telegram")
        val here = Uri.Builder().scheme("tg").authority("resolve").appendQueryParameter(who.first, who.second).appendQueryParameter("text", text).build()
        start(from, Intent(Intent.ACTION_VIEW, here)) ?: throw Refused("На телефоні немає Telegram")
    }

    private fun start(from: MainActivity, what: Intent): Unit? = try { from.startActivity(what) } catch (_: ActivityNotFoundException) { null }

    fun digits(number: String) = number.filter(Char::isDigit)
    /** An ordinary number. Service codes with * and #, and the short ones like 112, go through the dialer, where the person sees them. */
    fun plain(number: String) = digits(number).length > 3 && number.none { it == '*' || it == '#' || it == ',' || it == ';' }
}
