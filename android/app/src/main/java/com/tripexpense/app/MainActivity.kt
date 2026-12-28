package com.tripexpense.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.button.MaterialButton
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var settingsStore: ConnectionSettingsStore
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var webView: WebView
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorDetail: TextView

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null

    @Volatile
    private var currentPageOrigin: String? = null

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .followRedirects(false)
            .build()
    }

    private val settingsLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            loadConfiguredServer()
        } else if (settingsStore.getServerUrl().isBlank()) {
            finish()
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback ?: return@registerForActivityResult
        filePathCallback = null

        val uris = mutableListOf<Uri>()
        if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            when {
                data?.clipData != null -> {
                    for (i in 0 until data.clipData!!.itemCount) {
                        data.clipData!!.getItemAt(i).uri?.let { uris.add(it) }
                    }
                }
                data?.data != null -> uris.add(data.data!!)
                pendingCameraUri != null -> uris.add(pendingCameraUri!!)
            }
        }
        pendingCameraUri = null
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        launchImageChooser(includeCamera = granted)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        settingsStore = ConnectionSettingsStore(this)
        swipeRefresh = findViewById(R.id.swipe_refresh)
        webView = findViewById(R.id.web_view)
        errorOverlay = findViewById(R.id.error_overlay)
        errorDetail = findViewById(R.id.error_detail)

        swipeRefresh.setColorSchemeResources(R.color.primary, R.color.accent)
        swipeRefresh.setOnRefreshListener {
            webView.reload()
        }
        swipeRefresh.setOnChildScrollUpCallback { _, _ -> webView.scrollY > 0 }

        findViewById<MaterialButton>(R.id.btn_retry).setOnClickListener {
            errorOverlay.visibility = View.GONE
            if (webView.url.isNullOrBlank()) {
                loadConfiguredServer()
            } else {
                webView.reload()
            }
        }
        findViewById<MaterialButton>(R.id.btn_open_settings).setOnClickListener {
            openSettingsScreen()
        }

        configureWebView()
        setupBackNavigation()

        if (settingsStore.getServerUrl().isBlank()) {
            openSettingsScreen()
        } else {
            loadConfiguredServer()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, false)

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            loadWithOverviewMode = true
            useWideViewPort = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString TripExpenseAndroid/${BuildConfig.VERSION_NAME}"
        }

        webView.addJavascriptInterface(
            TripExpenseJsBridge(this, settingsStore) { currentPageOrigin },
            "TripExpenseAndroid"
        )

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                currentPageOrigin = ServerUrlValidator.extractOrigin(url)
                errorOverlay.visibility = View.GONE
                super.onPageStarted(view, url, favicon)
            }

            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                currentPageOrigin = ServerUrlValidator.extractOrigin(url)
                super.doUpdateVisitedHistory(view, url, isReload)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                swipeRefresh.isRefreshing = false
                CookieManager.getInstance().flush()
                super.onPageFinished(view, url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val targetUri = request?.url ?: return false
                val targetUrl = targetUri.toString()
                val serverOrigin = ServerUrlValidator.extractOrigin(settingsStore.getServerUrl())
                if (ServerUrlValidator.isSameOrigin(serverOrigin, targetUrl)) {
                    val headers = settingsStore.getAccessHeaders()
                    if (headers.isNotEmpty() && request.isForMainFrame) {
                        view?.loadUrl(targetUrl, headers)
                        return true
                    }
                    return false
                }
                openExternalUri(targetUri)
                return true
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val req = request ?: return null
                val requestUrl = req.url?.toString() ?: return null
                val serverOrigin = ServerUrlValidator.extractOrigin(settingsStore.getServerUrl())
                val headers = settingsStore.getAccessHeaders()

                if (!AccessHeadersHelper.shouldInterceptGetRequest(
                        req.method,
                        serverOrigin,
                        requestUrl,
                        headers
                    )
                ) {
                    return null
                }

                return executeWithHeaders(req, requestUrl, headers)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    swipeRefresh.isRefreshing = false
                    errorDetail.text = error?.description?.toString()
                        ?: "Check your server URL, network connection, or Access token."
                    errorOverlay.visibility = View.VISIBLE
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback

                val wantsCapture = fileChooserParams?.isCaptureEnabled == true
                val hasCamera = packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
                val hasPermission = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED

                if (hasCamera && !hasPermission && wantsCapture) {
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    launchImageChooser(includeCamera = hasCamera && hasPermission)
                }
                return true
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            enqueueDownload(url, userAgent, contentDisposition, mimeType)
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun loadConfiguredServer() {
        val url = settingsStore.getServerUrl()
        if (url.isBlank()) return
        errorOverlay.visibility = View.GONE
        currentPageOrigin = ServerUrlValidator.extractOrigin(url)
        val headers = settingsStore.getAccessHeaders()
        if (headers.isNotEmpty()) {
            webView.loadUrl(url, headers)
        } else {
            webView.loadUrl(url)
        }
    }

    fun openSettingsScreen() {
        val intent = Intent(this, SettingsActivity::class.java)
        settingsLauncher.launch(intent)
    }

    private fun executeWithHeaders(
        webRequest: WebResourceRequest,
        url: String,
        accessHeaders: Map<String, String>
    ): WebResourceResponse? {
        return try {
            val builder = Request.Builder().url(url).method(webRequest.method, null)
            for ((k, v) in webRequest.requestHeaders) {
                if (!k.equals("host", ignoreCase = true)) {
                    builder.header(k, v)
                }
            }
            for ((k, v) in accessHeaders) {
                builder.header(k, v)
            }
            val cookie = CookieManager.getInstance().getCookie(url)
            if (!cookie.isNullOrBlank()) {
                builder.header("Cookie", cookie)
            }

            val response = httpClient.newCall(builder.build()).execute()
            val cm = CookieManager.getInstance()
            for (setCookie in response.headers("Set-Cookie")) {
                cm.setCookie(url, setCookie)
            }

            val contentTypeHeader = response.header("Content-Type") ?: "application/octet-stream"
            val parts = contentTypeHeader.split(";")
            val mimeType = parts[0].trim().ifEmpty { "application/octet-stream" }
            val charset = parts.drop(1)
                .map { it.trim() }
                .firstOrNull { it.lowercase(Locale.US).startsWith("charset=") }
                ?.substringAfter("=")
                ?.trim()
                ?: "UTF-8"

            val responseHeaders = mutableMapOf<String, String>()
            for (name in response.headers.names()) {
                if (name.equals("content-encoding", ignoreCase = true) ||
                    name.equals("content-length", ignoreCase = true) ||
                    name.equals("transfer-encoding", ignoreCase = true)
                ) {
                    continue
                }
                responseHeaders[name] = response.header(name).orEmpty()
            }

            val reason = response.message.ifBlank { "OK" }
            val bodyStream = response.body?.byteStream()
            WebResourceResponse(
                mimeType,
                charset,
                response.code,
                reason,
                responseHeaders,
                bodyStream
            )
        } catch (_: IOException) {
            null
        }
    }

    private fun launchImageChooser(includeCamera: Boolean) {
        val galleryIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
        }

        val initialIntents = mutableListOf<Intent>()
        if (includeCamera) {
            val photoUri = createTempCameraUri()
            if (photoUri != null) {
                pendingCameraUri = photoUri
                val cameraIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                initialIntents.add(cameraIntent)
            }
        }

        val chooser = Intent.createChooser(galleryIntent, "Attach receipt photo").apply {
            if (initialIntents.isNotEmpty()) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, initialIntents.toTypedArray())
            }
        }

        try {
            fileChooserLauncher.launch(chooser)
        } catch (_: Exception) {
            pendingCameraUri = null
            filePathCallback?.onReceiveValue(null)
            filePathCallback = null
            Toast.makeText(this, "No camera or gallery app found", Toast.LENGTH_SHORT).show()
        }
    }

    private fun createTempCameraUri(): Uri? {
        return try {
            val dir = File(cacheDir, "camera").apply { mkdirs() }
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val file = File(dir, "receipt_${stamp}.jpg")
            FileProvider.getUriForFile(this, "${BuildConfig.APPLICATION_ID}.fileprovider", file)
        } catch (_: Exception) {
            null
        }
    }

    private fun enqueueDownload(
        url: String,
        userAgent: String,
        contentDisposition: String,
        mimeType: String
    ) {
        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setMimeType(mimeType)
                addRequestHeader("User-Agent", userAgent)
                val cookie = CookieManager.getInstance().getCookie(url)
                if (!cookie.isNullOrBlank()) {
                    addRequestHeader("Cookie", cookie)
                }
                val serverOrigin = ServerUrlValidator.extractOrigin(settingsStore.getServerUrl())
                if (ServerUrlValidator.isSameOrigin(serverOrigin, url)) {
                    for ((k, v) in settingsStore.getAccessHeaders()) {
                        addRequestHeader(k, v)
                    }
                }
                setTitle(fileName)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.enqueue(request)
            Toast.makeText(this, "Downloading $fileName…", Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            openExternalUri(Uri.parse(url))
        }
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            Toast.makeText(this, "No app available to open this link", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        webView.destroy()
        super.onDestroy()
    }
}
