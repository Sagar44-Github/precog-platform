package org.precog.soc

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * The phone app: the web app's phone screens, plus what a web page cannot do on a classroom network without https:
 * notifications while it is closed (WatchService) and the fingerprint before a response is confirmed (Fingerprint).
 */
class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var setup: View
    private lateinit var message: TextView
    private lateinit var address: EditText
    private var server: String? = null
    private var failed = false

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { startWatching() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        web = findViewById(R.id.web)
        setup = findViewById(R.id.setup)
        message = findViewById(R.id.setup_message)
        address = findViewById(R.id.address)

        // Android 15 draws apps under the status and navigation bars; keep clear of them and of the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) {
            if (web.visibility == View.VISIBLE && web.canGoBack()) web.goBack() else { isEnabled = false; onBackPressedDispatcher.onBackPressed(); isEnabled = true }
        }
        findViewById<Button>(R.id.connect).setOnClickListener { connect(address.text.toString()) }
        address.setOnEditorActionListener { _, action, _ -> (action == EditorInfo.IME_ACTION_GO).also { if (it) connect(address.text.toString()) } }

        prepareWeb()
        val saved = settings().getString(SERVER, null)
        address.setText(saved?.substringAfter("://") ?: "")
        if (saved != null) open(saved, Notices.page(intent.getStringExtra(PAGE)))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val page = intent.getStringExtra(PAGE) ?: return
        server?.let { web.loadUrl(it + Notices.page(page)) }
    }

    override fun onStart() {
        super.onStart()
        visible = true
    }

    override fun onStop() {
        visible = false
        CookieManager.getInstance().flush()
        super.onStop()
    }

    private fun settings() = getSharedPreferences("precog", MODE_PRIVATE)

    // ---------- which laptop ----------

    /** Checks that Precog answers there before the address is kept. */
    private fun connect(typed: String) {
        val origin = ServerAddress.normalize(typed)
        if (origin == null) {
            message.text = "This address cannot be used. It looks like 192.168.1.20:5000. Without https, only addresses of the local network are allowed."
            return
        }
        message.setText(R.string.server_checking)
        thread {
            val found = answersAsPrecog(origin)
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                if (found) {
                    settings().edit().putString(SERVER, origin).apply()
                    open(origin, Notices.HOME)
                } else {
                    message.text = "Precog does not answer at $origin. Is it started, and are both on the same Wi-Fi?"
                }
            }
        }
    }

    private fun answersAsPrecog(origin: String): Boolean = try {
        val connection = URL("$origin/api/x/health").openConnection() as HttpURLConnection
        connection.connectTimeout = 4000
        connection.readTimeout = 4000
        connection.instanceFollowRedirects = false
        connection.responseCode == 200 && JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).length() > 0
    } catch (_: Exception) {
        false
    }

    private fun askForAddress(title: Int, text: String) {
        web.visibility = View.GONE
        setup.visibility = View.VISIBLE
        findViewById<TextView>(R.id.setup_title).setText(title)
        message.text = text
        WatchService.stop(this)
    }

    // ---------- the web app ----------

    private fun open(origin: String, page: String) {
        server = origin
        failed = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // Only pages of this one server can ask for the fingerprint.
            WebViewCompat.removeWebMessageListener(web, BRIDGE)
            WebViewCompat.addWebMessageListener(web, BRIDGE, setOf(origin)) { _, request, _, mainFrame, reply ->
                val ask = try { JSONObject(request.data ?: "") } catch (_: Exception) { return@addWebMessageListener }
                if (!mainFrame || ask.optString("type") != "confirm") return@addWebMessageListener
                val id = ask.optString("id")
                Fingerprint.ask(this, ask.optString("title").take(80), ask.optString("text").take(160)) { answer ->
                    reply.postMessage(JSONObject().put("id", id).put("result", answer).toString())
                }
            }
        }
        web.loadUrl(origin + page)
    }

    @SuppressLint("SetJavaScriptEnabled") // the web app is the point of this app; it is our own server only
    private fun prepareWeb() {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString PrecogAndroid/1.0"
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (ServerAddress.sameOrigin(server ?: return true, request.url.toString())) return false
                if (request.isForMainFrame && request.url.scheme in listOf("https", "http")) openOutside(request.url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) { failed = false }

            override fun onPageFinished(view: WebView, url: String?) {
                if (failed) return
                setup.visibility = View.GONE
                web.visibility = View.VISIBLE
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                // The web app changes pages without loading them; reaching a phone screen means someone is signed in.
                if (Uri.parse(url ?: "").path?.startsWith(Notices.HOME) == true) watchOnce()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                failed = true
                askForAddress(R.string.offline_title, "Start Precog on the laptop, then connect again.")
            }
        }
    }

    private fun openOutside(link: Uri) {
        try { startActivity(Intent(Intent.ACTION_VIEW, link)) } catch (_: Exception) { /* no browser installed */ }
    }

    // ---------- notifications ----------

    private var asked = false
    private fun watchOnce() {
        if (asked) return
        asked = true
        val missing = Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        if (missing) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) else startWatching()
    }

    private fun startWatching() {
        val origin = server ?: return
        try { WatchService.start(this, origin) } catch (_: IllegalStateException) { asked = false /* left the app meanwhile */ }
    }

    companion object {
        const val PAGE = "page"
        private const val SERVER = "server"
        private const val BRIDGE = "precogAndroid"

        /** While the app is on screen, the screen itself shows the news. */
        @Volatile var visible = false
    }
}
