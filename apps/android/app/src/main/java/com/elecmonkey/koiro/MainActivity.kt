package com.elecmonkey.koiro

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.view.WindowInsets
import android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
import android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var webView: WebView
    private lateinit var imageCache: ImageCache
    private lateinit var audioCache: AudioCache
    private lateinit var updateManager: UpdateManager
    private val bridgeWorker = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var notificationPermissionRequested = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        imageCache = ImageCache(cacheDir)
        audioCache = AudioCache(cacheDir)
        MediaPlaybackService.imageCache = imageCache
        MediaPlaybackService.commandListener = { action, positionMs ->
            dispatchMediaCommand(action, positionMs)
        }
        updateManager =
            UpdateManager(
                context = this,
                assets = assets,
                onStateChanged = { state -> pushUpdateState(state) },
                onReloadRequested = {
                    if (!isDestroyed) {
                        webView.loadUrl(WebDist.HOME)
                    }
                },
            )

        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
        }
        webView.webViewClient = Client(WebDist(assets, updateManager), imageCache, audioCache)
        webView.webChromeClient = ChromeClient()
        webView.addJavascriptInterface(ShellBridge(), "KoiroShell")
        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            startDownload(url, userAgent, contentDisposition, mimetype)
        }

        root = FrameLayout(this)
        root.addView(webView)
        root.setOnApplyWindowInsetsListener { view, insets ->
            val bars =
                insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime(),
                )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
        setContentView(root)
        applyLightTheme()

        onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
            if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
        }

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            updateManager.startHealthWatchdogIfNeeded()
            webView.loadUrl(WebDist.HOME)
        }

        // Delay background update check slightly so it does not compete with first paint.
        mainHandler.postDelayed({ updateManager.checkForUpdates(manual = false) }, AUTO_CHECK_DELAY_MS)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onStop() {
        super.onStop()
        // Cookies are otherwise written with a delay, and a killed process would lose a new session.
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        MediaPlaybackService.commandListener = null
        MediaPlaybackService.imageCache = null
        MediaPlaybackService.stop(this)
        clearFileChooserCallback()
        mainHandler.removeCallbacksAndMessages(null)
        bridgeWorker.shutdown()
        updateManager.close()
        imageCache.close()
        audioCache.close()
        root.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
    ) {
        if (requestCode == FILE_CHOOSER_REQUEST) {
            val callback = fileChooserCallback
            fileChooserCallback = null
            callback?.onReceiveValue(extractSelectedUris(resultCode, data))
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun extractSelectedUris(
        resultCode: Int,
        data: Intent?,
    ): Array<Uri>? {
        if (resultCode != RESULT_OK || data == null) return null
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            return Array(clip.itemCount) { index -> clip.getItemAt(index).uri }
        }
        return WebChromeClient.FileChooserParams.parseResult(resultCode, data)
    }

    private fun clearFileChooserCallback() {
        fileChooserCallback?.onReceiveValue(null)
        fileChooserCallback = null
    }

    /** Colors the area behind the system bars to match Koiro's warm paper background. */
    private fun applyLightTheme() {
        val background = getColor(R.color.background)
        root.setBackgroundColor(background)
        webView.setBackgroundColor(background)
        val lightBars = APPEARANCE_LIGHT_STATUS_BARS or APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(lightBars, lightBars)
    }

    private fun startDownload(
        url: String,
        userAgent: String,
        contentDisposition: String,
        mimetype: String,
    ) {
        val uri = Uri.parse(url)
        val filename = URLUtil.guessFileName(url, contentDisposition, mimetype)
        val request =
            DownloadManager.Request(uri).apply {
                setTitle(filename)
                setMimeType(mimetype)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                addRequestHeader("User-Agent", userAgent)
                CookieManager.getInstance().getCookie(url)?.let { cookie ->
                    addRequestHeader("Cookie", cookie)
                }
            }
        val manager = getSystemService(DownloadManager::class.java)
        if (manager != null) {
            manager.enqueue(request)
            Toast.makeText(this, "开始下载：$filename", Toast.LENGTH_SHORT).show()
        }
    }

    private fun resolveBridge(
        callId: String,
        payloadJson: String,
    ) {
        val escapedId = JSONObject.quote(callId)
        val escapedPayload = JSONObject.quote(payloadJson)
        runOnUiThread {
            if (!isDestroyed) {
                webView.evaluateJavascript(
                    "window.__koiroBridgeResolve && window.__koiroBridgeResolve($escapedId, $escapedPayload);",
                    null,
                )
            }
        }
    }

    private fun pushUpdateState(state: UpdateState) {
        val escapedPayload = JSONObject.quote(state.toJson())
        runOnUiThread {
            if (!isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__koiroUpdateStateChanged && window.__koiroUpdateStateChanged($escapedPayload);",
                    null,
                )
            }
        }
    }

    private fun dispatchMediaCommand(
        action: String,
        positionMs: Long,
    ) {
        val escapedAction = JSONObject.quote(action)
        runOnUiThread {
            if (!isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__koiroMediaCommand && window.__koiroMediaCommand($escapedAction, $positionMs);",
                    null,
                )
            }
        }
    }

    private fun ensureNotificationPermissionOnce() {
        if (notificationPermissionRequested) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            notificationPermissionRequested = true
            return
        }
        notificationPermissionRequested = true
        runOnUiThread {
            if (!isDestroyed) {
                requestPermissions(
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    NOTIFICATION_PERMISSION_REQUEST,
                )
            }
        }
    }

    private fun buildOverviewJson(): String {
        val audio = audioCache.stats()
        val images = imageCache.stats()
        val itemsArray = JSONArray()
        for (item in audio.items) {
            itemsArray.put(
                JSONObject().apply {
                    put("versionId", item.versionId)
                    put("songId", item.songId)
                    put("title", item.title)
                    put("artist", item.artist)
                    put("versionName", item.versionName)
                    put("bytes", item.bytes)
                    put("lastUsedAt", item.lastUsedAt)
                },
            )
        }
        return JSONObject()
            .apply {
                put("audioBytes", audio.bytes)
                put("audioLimitBytes", audio.limitBytes)
                put("audioItems", itemsArray)
                put("imageBytes", images.bytes)
                put("imageCount", images.count)
                put("imageLimitBytes", images.limitBytes)
            }.toString()
    }

    /** Native bridge exposed as `window.KoiroShell` for the Android-only cache manager & logout cleanup. */
    private inner class ShellBridge {
        @JavascriptInterface
        fun recordTrackMeta(
            versionId: String,
            songId: String,
            title: String,
            artist: String,
            versionName: String,
        ) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                audioCache.recordTrackMeta(versionId, songId, title, artist, versionName)
            }
        }

        @JavascriptInterface
        fun getCacheOverview(callId: String) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                resolveBridge(callId, buildOverviewJson())
            }
        }

        @JavascriptInterface
        fun deleteAudioItem(
            callId: String,
            versionId: String,
        ) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                audioCache.deleteItem(versionId)
                resolveBridge(callId, buildOverviewJson())
            }
        }

        @JavascriptInterface
        fun clearAudioCache(callId: String) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                audioCache.clear()
                if (callId.isNotEmpty()) {
                    resolveBridge(callId, buildOverviewJson())
                }
            }
        }

        @JavascriptInterface
        fun clearImageCache(callId: String) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                imageCache.clear()
                if (callId.isNotEmpty()) {
                    resolveBridge(callId, buildOverviewJson())
                }
            }
        }

        @JavascriptInterface
        fun clearAllMediaCache(callId: String) {
            if (bridgeWorker.isShutdown) return
            bridgeWorker.execute {
                audioCache.clear()
                imageCache.clear()
                if (callId.isNotEmpty()) {
                    resolveBridge(callId, buildOverviewJson())
                }
            }
        }

        @JavascriptInterface
        fun markBundleHealthy() {
            updateManager.markBundleHealthy()
        }

        @JavascriptInterface
        fun getUpdateState(callId: String) {
            resolveBridge(callId, updateManager.currentState().toJson())
        }

        @JavascriptInterface
        fun checkForUpdate(callId: String) {
            updateManager.checkForUpdates(manual = true) { state ->
                resolveBridge(callId, state.toJson())
            }
        }

        @JavascriptInterface
        fun applyUpdate() {
            updateManager.applyPendingUpdate()
        }

        @JavascriptInterface
        fun syncMediaSession(payloadJson: String) {
            try {
                val json = JSONObject(payloadJson)
                val state = json.optString("state", MediaPlaybackService.STATE_STOPPED)
                val title = json.optString("title", "")
                if (state == MediaPlaybackService.STATE_STOPPED || title.isEmpty()) {
                    MediaPlaybackService.stop(this@MainActivity)
                    return
                }
                ensureNotificationPermissionOnce()
                MediaPlaybackService.sync(
                    this@MainActivity,
                    MediaSessionSnapshot(
                        title = title,
                        artist = json.optString("artist", ""),
                        album = json.optString("album", ""),
                        coverUrl = json.optString("coverUrl", ""),
                        state = state,
                        positionMs = json.optLong("positionMs", 0L),
                        durationMs = json.optLong("durationMs", 0L),
                    ),
                )
            } catch (_: Exception) {
                // Ignore malformed payloads from JS.
            }
        }
    }

    private inner class ChromeClient : WebChromeClient() {
        @Suppress("DEPRECATION")
        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean {
            clearFileChooserCallback()
            fileChooserCallback = filePathCallback
            val intent =
                fileChooserParams.createIntent().apply {
                    if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
            return try {
                startActivityForResult(intent, FILE_CHOOSER_REQUEST)
                true
            } catch (_: ActivityNotFoundException) {
                clearFileChooserCallback()
                false
            }
        }
    }

    private inner class Client(
        private val dist: WebDist,
        private val images: ImageCache,
        private val audio: AudioCache,
    ) : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? =
            dist.respond(request.url) ?: audio.respond(request) ?: images.respond(request)

        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest,
        ): Boolean {
            if (WebDist.isSite(request.url)) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
            } catch (_: ActivityNotFoundException) {
                // No app opens this link. The page stays as it is.
            }
            return true
        }
    }

    private companion object {
        const val FILE_CHOOSER_REQUEST = 1001
        const val NOTIFICATION_PERMISSION_REQUEST = 1002
        const val AUTO_CHECK_DELAY_MS = 1_500L
    }
}
