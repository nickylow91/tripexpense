package com.tripexpense.app

import android.app.Activity
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

class SettingsActivity : AppCompatActivity() {

    private lateinit var settingsStore: ConnectionSettingsStore
    private lateinit var urlLayout: TextInputLayout
    private lateinit var urlInput: TextInputEditText
    private lateinit var clientIdInput: TextInputEditText
    private lateinit var clientSecretInput: TextInputEditText
    private lateinit var statusText: TextView
    private lateinit var testButton: MaterialButton

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        settingsStore = ConnectionSettingsStore(this)
        urlLayout = findViewById(R.id.layout_server_url)
        urlInput = findViewById(R.id.input_server_url)
        clientIdInput = findViewById(R.id.input_cf_client_id)
        clientSecretInput = findViewById(R.id.input_cf_client_secret)
        statusText = findViewById(R.id.status_text)
        testButton = findViewById(R.id.btn_test_connection)

        urlInput.setText(settingsStore.getServerUrl())
        clientIdInput.setText(settingsStore.getCfClientId())
        clientSecretInput.setText(settingsStore.getCfClientSecret())

        testButton.setOnClickListener { testConnection() }
        findViewById<MaterialButton>(R.id.btn_save).setOnClickListener { saveAndReturn() }
        findViewById<MaterialButton>(R.id.btn_clear_cookies).setOnClickListener { clearCookies() }
    }

    private fun testConnection() {
        urlLayout.error = null
        val normalized = ServerUrlValidator.normalizeUrl(urlInput.text?.toString())
        if (normalized == null) {
            urlLayout.error = "Enter a valid http:// or https:// server URL"
            return
        }

        val headers = AccessHeadersHelper.buildHeaders(
            clientIdInput.text?.toString(),
            clientSecretInput.text?.toString()
        )
        testButton.isEnabled = false
        showStatus("Checking $normalized/api/health…", isError = false)

        Thread {
            try {
                val builder = Request.Builder().url("$normalized/api/health").get()
                for ((k, v) in headers) {
                    builder.header(k, v)
                }
                val response = httpClient.newCall(builder.build()).execute()
                response.use { res ->
                    val body = res.body?.string().orEmpty()
                    val ok = res.isSuccessful && body.contains("\"ok\":true")
                    runOnUiThread {
                        testButton.isEnabled = true
                        if (ok) {
                            showStatus("Connected! Server is healthy (HTTP ${res.code}).", isError = false)
                        } else {
                            showStatus("Server responded with HTTP ${res.code}. Check URL or Cloudflare Access token.", isError = true)
                        }
                    }
                }
            } catch (ex: Exception) {
                runOnUiThread {
                    testButton.isEnabled = true
                    showStatus("Connection failed: ${ex.message ?: ex.javaClass.simpleName}", isError = true)
                }
            }
        }.start()
    }

    private fun saveAndReturn() {
        urlLayout.error = null
        val normalized = ServerUrlValidator.normalizeUrl(urlInput.text?.toString())
        if (normalized == null) {
            urlLayout.error = "Enter a valid http:// or https:// server URL"
            return
        }
        val clientId = clientIdInput.text?.toString().orEmpty().trim()
        val clientSecret = clientSecretInput.text?.toString().orEmpty().trim()

        if ((clientId.isNotEmpty() && clientSecret.isEmpty()) || (clientId.isEmpty() && clientSecret.isNotEmpty())) {
            showStatus("Enter both CF-Access-Client-Id and CF-Access-Client-Secret, or leave both blank.", isError = true)
            return
        }

        try {
            settingsStore.save(normalized, clientId, clientSecret)
            setResult(Activity.RESULT_OK)
            finish()
        } catch (ex: Exception) {
            showStatus("Could not save encrypted settings: ${ex.message}", isError = true)
        }
    }

    private fun clearCookies() {
        val cm = CookieManager.getInstance()
        cm.removeAllCookies {
            cm.flush()
            runOnUiThread {
                Toast.makeText(this, "Saved session cookies cleared", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun showStatus(message: String, isError: Boolean) {
        statusText.visibility = View.VISIBLE
        statusText.text = message
        statusText.setTextColor(
            ContextCompat.getColor(this, if (isError) R.color.danger else R.color.accent)
        )
    }
}
