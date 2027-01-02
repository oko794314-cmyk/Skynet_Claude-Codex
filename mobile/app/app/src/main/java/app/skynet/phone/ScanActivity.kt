package app.skynet.phone

import android.content.pm.PackageManager
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.journeyapps.barcodescanner.BarcodeResult
import com.journeyapps.barcodescanner.CaptureManager
import com.journeyapps.barcodescanner.DecoratedBarcodeView

/** The QR scanner: the library reads the code, everything that is seen is ours ([ScanFrame]). */
class ScanActivity : ComponentActivity() {
    private lateinit var capture: CaptureManager
    private lateinit var scan: DecoratedBarcodeView

    override fun onCreate(state: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(state)
        setContentView(R.layout.scan)
        scan = findViewById(R.id.scan)
        val over = findViewById<View>(R.id.over)
        val edge = over.paddingTop
        ViewCompat.setOnApplyWindowInsetsListener(over) { v, all ->
            val bars = all.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(edge + bars.left, edge + bars.top, edge + bars.right, edge + bars.bottom)
            all
        }
        findViewById<View>(R.id.close).setOnClickListener { finish() }
        val torch = findViewById<View>(R.id.torch)
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)) torch.visibility = View.GONE
        torch.setOnClickListener { if (it.isActivated) scan.setTorchOff() else scan.setTorchOn(); it.isActivated = !it.isActivated }

        val frame = scan.viewFinder as ScanFrame
        capture = object : CaptureManager(this, scan) {
            /** The code is read: a moment of joy first, then the answer. */
            override fun returnResult(result: BarcodeResult) {
                frame.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                scan.statusView.animate().alpha(0f).duration = 160
                over.animate().alpha(0f).duration = 160
                frame.found(result.bitmap) { super.returnResult(result) }
            }
        }
        capture.initializeFromIntent(intent, state)
        capture.decode()
    }

    override fun onResume() { super.onResume(); capture.onResume() }
    override fun onPause() { super.onPause(); capture.onPause() }
    override fun onDestroy() { super.onDestroy(); capture.onDestroy() }
    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); capture.onSaveInstanceState(out) }
    override fun onKeyDown(code: Int, event: KeyEvent): Boolean = scan.onKeyDown(code, event) || super.onKeyDown(code, event)

    @Deprecated("The library asks for the camera the old way")
    override fun onRequestPermissionsResult(code: Int, names: Array<String>, answers: IntArray) {
        @Suppress("DEPRECATION") super.onRequestPermissionsResult(code, names, answers)
        capture.onRequestPermissionsResult(code, names, answers)
    }
}
