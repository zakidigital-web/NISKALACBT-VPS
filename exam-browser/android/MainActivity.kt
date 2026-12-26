package id.web.zakidigital.niskalacbt.exambrowser

import android.annotation.SuppressLint
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import java.net.URLDecoder

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var serverUrl: String = "https://cbt.zakidigital.web.id"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 1. Anti-Screenshot & Anti-Screen Recording (FLAG_SECURE)
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )

        // 2. Parse Deep Link (niskalacbt://connect?config=...)
        intent?.data?.getQueryParameter("config")?.let { encodedConfigUrl ->
            val decoded = URLDecoder.decode(encodedConfigUrl, "UTF-8")
            if (decoded.startsWith("http")) {
                serverUrl = decoded.substringBefore("/api/exambrowser")
            }
        }

        webView = WebView(this)
        setContentView(webView)

        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.userAgentString = "${settings.userAgentString} NiskalaExamBrowser/1.0"
        webView.webViewClient = WebViewClient()
        webView.loadUrl(serverUrl)

        enableImmersiveAndLockTask()
    }

    private fun enableImmersiveAndLockTask() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.insetsController?.let { controller ->
                controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                controller.systemBarsBehavior =
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    or View.SYSTEM_UI_FLAG_FULLSCREEN
                    or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                )
        }
        try {
            startLockTask()
        } catch (_: Exception) {
            // Requires Screen Pinning / Device Owner permission
        }
    }
}
