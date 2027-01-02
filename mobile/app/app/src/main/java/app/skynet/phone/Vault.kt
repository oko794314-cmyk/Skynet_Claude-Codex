package app.skynet.phone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The keys of the account and of the models, closed with a key that the phone's own hardware keeps and never gives out. */
class Vault(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "vault"))
    private val store = KeyStore.getInstance(STORE).apply { load(null) }

    @Synchronized fun read(): String {
        if (!file.baseFile.exists()) return ""
        val raw = file.readFully()
        val key = store.getKey(NAME, null) as? SecretKey ?: return "" // the hardware key is gone, so nothing can open the file
        return try {
            Cipher.getInstance(HOW).run { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, raw, 0, 12)); String(doFinal(raw, 12, raw.size - 12)) }
        } catch (_: AEADBadTagException) { "" }
    }

    @Synchronized fun write(value: String) {
        val cipher = Cipher.getInstance(HOW).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val shut = cipher.iv + cipher.doFinal(value.toByteArray())
        val out = file.startWrite()
        try { out.write(shut); file.finishWrite(out) } catch (e: Exception) { file.failWrite(out); throw e }
    }

    @Throws(GeneralSecurityException::class)
    private fun key(): SecretKey = store.getKey(NAME, null) as? SecretKey ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).run {
        init(KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        generateKey()
    }

    private companion object { const val STORE = "AndroidKeyStore"; const val NAME = "skynet"; const val HOW = "AES/GCM/NoPadding" }
}
