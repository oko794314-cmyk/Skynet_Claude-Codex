package app.skynet.phone

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.util.Base64
import org.json.JSONObject
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/** Who this phone is: a key made inside its protected hardware (StrongBox or the TEE) that cannot be copied out, only asked to sign.
 *  The same as skynet_core/accounts/hardware.py on a computer. Lives as long as the app is installed. */
object Hardware {
    private const val STORE = "AndroidKeyStore"
    private const val NAME = "skynet.device"

    @Synchronized fun prove(text: String, at: Long): JSONObject {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        if (!store.containsAlias(NAME)) try { make(true) } catch (_: StrongBoxUnavailableException) { make(false) }
        val pub = store.getCertificate(NAME).publicKey.encoded
        val sig = Signature.getInstance("SHA256withECDSA").run { initSign(store.getKey(NAME, null) as PrivateKey); update("$text$at".toByteArray()); sign() }
        val id = MessageDigest.getInstance("SHA-256").digest(pub).joinToString("") { "%02x".format(it) }.take(32)
        return JSONObject().put("id", id).put("kind", "phone").put("at", at).put("pub", Base64.encodeToString(pub, Base64.NO_WRAP)).put("sig", Base64.encodeToString(sig, Base64.NO_WRAP))
    }

    private fun make(strong: Boolean) = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE).run {
        initialize(KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_SIGN).setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256).apply { setIsStrongBoxBacked(strong) }.build())
        generateKeyPair()
    }
}
