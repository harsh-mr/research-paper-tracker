package com.quantafeed.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.SystemClock
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher

class MainActivity : Activity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var fullscreenContainer: FrameLayout
    private lateinit var loadingProgress: ProgressBar
    private lateinit var offlineOverlay: LinearLayout
    private lateinit var offlineTitle: TextView
    private lateinit var offlineMessage: TextView
    private lateinit var retryButton: Button

    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private var isDarkTheme: Boolean = false
    private var lastBackPressMs: Long = 0L
    private var isShowingOffline: Boolean = false
    private var pendingFailedUrl: String? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var backInvokedCallback: OnBackInvokedCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        setTheme(R.style.Theme_QuantaFeed)
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        rootContainer = findViewById(R.id.rootContainer)
        webView = findViewById(R.id.webView)
        fullscreenContainer = findViewById(R.id.fullscreenContainer)
        loadingProgress = findViewById(R.id.loadingProgress)
        offlineOverlay = findViewById(R.id.offlineOverlay)
        offlineTitle = findViewById(R.id.offlineTitle)
        offlineMessage = findViewById(R.id.offlineMessage)
        retryButton = findViewById(R.id.retryButton)

        isDarkTheme = isSystemDarkMode()
        setupEdgeToEdgeInsets()
        applySystemTheme(isDarkTheme)
        setupWebView()
        setupOfflineRetry()
        registerBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            val initialUrl = extractDeepLinkUrl(intent) ?: BuildConfig.APP_URL
            loadAppUrl(initialUrl)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractDeepLinkUrl(intent)?.let { deepUrl ->
            loadAppUrl(deepUrl)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        unregisterNetworkCallback()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        }
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
        webView.stopLoading()
        webView.removeJavascriptInterface(QuantaWebBridge.INTERFACE_NAME)
        webView.destroy()
        super.onDestroy()
    }

    private fun setupEdgeToEdgeInsets() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                @Suppress("DEPRECATION")
                window.setDecorFitsSystemWindows(false)
            }
            rootContainer.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.ime(),
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                WindowInsets.CONSUMED
            }
        }
    }

    fun applySystemTheme(dark: Boolean) {
        isDarkTheme = dark
        val surfaceColor = if (dark) COLOR_SURFACE_DARK else COLOR_SURFACE_LIGHT
        val canvasColor = if (dark) COLOR_CANVAS_DARK else COLOR_CANVAS_LIGHT
        val inkColor = if (dark) COLOR_INK_DARK else COLOR_INK_LIGHT
        val mutedColor = if (dark) COLOR_MUTED_DARK else COLOR_MUTED_LIGHT

        rootContainer.setBackgroundColor(surfaceColor)
        webView.setBackgroundColor(canvasColor)
        offlineOverlay.setBackgroundColor(canvasColor)
        offlineTitle.setTextColor(inkColor)
        offlineMessage.setTextColor(mutedColor)

        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            window.statusBarColor = surfaceColor
            window.navigationBarColor = surfaceColor
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            val appearance = if (dark) 0 else mask
            window.insetsController?.setSystemBarsAppearance(appearance, mask)
        } else {
            @Suppress("DEPRECATION")
            var flags = window.decorView.systemUiVisibility
            @Suppress("DEPRECATION")
            flags = if (dark) {
                flags and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
            } else {
                flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                @Suppress("DEPRECATION")
                flags = if (dark) {
                    flags and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
                } else {
                    flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                }
            }
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = flags
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            userAgentString = "$userAgentString QuantaFeedAndroid/${BuildConfig.VERSION_NAME}"
        }

        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.addJavascriptInterface(QuantaWebBridge(this), QuantaWebBridge.INTERFACE_NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url ?: return false
                if (isAllowedUri(uri)) {
                    return false
                }
                CustomTabsHelper.openExternalUrl(this@MainActivity, uri, isDarkTheme)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                loadingProgress.visibility = View.VISIBLE
                loadingProgress.progress = 15
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                loadingProgress.visibility = View.GONE
                if (url != null && isAllowedUri(Uri.parse(url))) {
                    view.evaluateJavascript(QuantaWebBridge.BRIDGE_JS, null)
                    if (isShowingOffline && isNetworkAvailable()) {
                        hideOfflineOverlay()
                    }
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    showOfflineOverlay(request.url?.toString() ?: BuildConfig.APP_URL)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (newProgress >= 100) {
                    loadingProgress.visibility = View.GONE
                } else {
                    loadingProgress.visibility = View.VISIBLE
                    loadingProgress.progress = newProgress
                }
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?,
            ): Boolean {
                // Handle target="_blank" external links (arXiv PDF, GitHub, Hugging Face)
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@MainActivity).apply {
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            childView: WebView,
                            request: WebResourceRequest,
                        ): Boolean {
                            val targetUri = request.url
                            if (targetUri != null) {
                                if (isAllowedUri(targetUri)) {
                                    this@MainActivity.webView.loadUrl(targetUri.toString())
                                } else {
                                    CustomTabsHelper.openExternalUrl(
                                        this@MainActivity,
                                        targetUri,
                                        isDarkTheme,
                                    )
                                }
                            }
                            childView.destroy()
                            return true
                        }
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback

                val intent = try {
                    fileChooserParams.createIntent()
                } catch (_: Exception) {
                    Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                }

                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQUEST_FILE_CHOOSER)
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    false
                }
            }

            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                if (customFullscreenView != null) {
                    callback.onCustomViewHidden()
                    return
                }
                customFullscreenView = view
                customViewCallback = callback
                fullscreenContainer.addView(
                    view,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT,
                    ),
                )
                fullscreenContainer.visibility = View.VISIBLE
                webView.visibility = View.GONE
            }

            override fun onHideCustomView() {
                exitFullscreenVideo()
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_FILE_CHOOSER) {
            val callback = fileChooserCallback
            fileChooserCallback = null
            if (callback == null) return
            val results = if (resultCode == RESULT_OK && data != null) {
                val clip = data.clipData
                when {
                    clip != null && clip.itemCount > 0 -> {
                        Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                    }
                    data.data != null -> arrayOf(data.data!!)
                    else -> null
                }
            } else {
                null
            }
            callback.onReceiveValue(results)
        }
    }

    private fun setupOfflineRetry() {
        retryButton.setOnClickListener {
            val target = pendingFailedUrl ?: BuildConfig.APP_URL
            hideOfflineOverlay()
            loadAppUrl(target)
        }
    }

    private fun loadAppUrl(url: String) {
        webView.settings.cacheMode = if (isNetworkAvailable()) {
            WebSettings.LOAD_DEFAULT
        } else {
            WebSettings.LOAD_CACHE_ELSE_NETWORK
        }
        webView.loadUrl(url)
    }

    private fun showOfflineOverlay(failedUrl: String) {
        pendingFailedUrl = failedUrl
        isShowingOffline = true
        offlineOverlay.visibility = View.VISIBLE
        loadingProgress.visibility = View.GONE
        registerNetworkCallback()
    }

    private fun hideOfflineOverlay() {
        isShowingOffline = false
        offlineOverlay.visibility = View.GONE
        unregisterNetworkCallback()
    }

    private fun registerNetworkCallback() {
        if (networkCallback != null) return
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                runOnUiThread {
                    if (isShowingOffline) {
                        val target = pendingFailedUrl ?: BuildConfig.APP_URL
                        hideOfflineOverlay()
                        loadAppUrl(target)
                    }
                }
            }
        }
        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        try {
            cm.registerNetworkCallback(request, callback)
            networkCallback = callback
        } catch (_: Exception) {
            // Ignore on restricted devices
        }
    }

    private fun unregisterNetworkCallback() {
        val callback = networkCallback ?: return
        networkCallback = null
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        try {
            cm.unregisterNetworkCallback(callback)
        } catch (_: Exception) {
            // Already unregistered
        }
    }

    private fun registerBackNavigation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val cb = OnBackInvokedCallback { handleBackAction() }
            backInvokedCallback = cb
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                cb,
            )
        }
    }

    @Deprecated("Handled alongside API 33+ OnBackInvokedCallback")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        handleBackAction()
    }

    private fun handleBackAction() {
        if (customFullscreenView != null) {
            exitFullscreenVideo()
            return
        }

        if (isShowingOffline) {
            finish()
            return
        }

        webView.evaluateJavascript(
            "(function(){ return window.__quantaHandleBack ? window.__quantaHandleBack() : false; })()",
        ) { result ->
            if (result == "true") return@evaluateJavascript
            if (webView.canGoBack()) {
                webView.goBack()
                return@evaluateJavascript
            }
            val now = SystemClock.elapsedRealtime()
            if (now - lastBackPressMs < BACK_EXIT_WINDOW_MS) {
                finish()
            } else {
                lastBackPressMs = now
                Toast.makeText(this, R.string.press_back_again, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun exitFullscreenVideo() {
        val view = customFullscreenView ?: return
        fullscreenContainer.removeView(view)
        fullscreenContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        customFullscreenView = null
        customViewCallback?.onCustomViewHidden()
        customViewCallback = null
    }

    fun isWebViewOnAllowedHost(): Boolean {
        val current = webView.url ?: return false
        return isAllowedUri(Uri.parse(current))
    }

    private fun isAllowedUri(uri: Uri): Boolean {
        if (uri.scheme?.lowercase() != "https") return false
        val host = uri.host?.lowercase() ?: return false
        return host in ALLOWED_HOSTS
    }

    private fun extractDeepLinkUrl(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_VIEW) return null
        val uri = intent.data ?: return null
        return if (isAllowedUri(uri)) uri.toString() else null
    }

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return true
        val active = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun isSystemDarkMode(): Boolean {
        val nightMask = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return nightMask == Configuration.UI_MODE_NIGHT_YES
    }

    companion object {
        private const val REQUEST_FILE_CHOOSER = 1001
        private const val BACK_EXIT_WINDOW_MS = 2000L

        private val ALLOWED_HOSTS = setOf(
            "quantafeed.com",
            "www.quantafeed.com",
            "papers.quantafeed.com",
            "research-paper-tracker.pages.dev",
        )

        private const val COLOR_SURFACE_LIGHT = 0xFFFFFFFF.toInt()
        private const val COLOR_CANVAS_LIGHT = 0xFFF6F5F0.toInt()
        private const val COLOR_INK_LIGHT = 0xFF141413.toInt()
        private const val COLOR_MUTED_LIGHT = 0xFF65635B.toInt()

        private const val COLOR_SURFACE_DARK = 0xFF15171A.toInt()
        private const val COLOR_CANVAS_DARK = 0xFF0E0F11.toInt()
        private const val COLOR_INK_DARK = 0xFFF3F2EC.toInt()
        private const val COLOR_MUTED_DARK = 0xFF939188.toInt()
    }
}
