package com.tripexpense.app

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class ConnectionSettingsStore(context: Context) {
    private val appContext = context.applicationContext

    private val plainPrefs: SharedPreferences =
        appContext.getSharedPreferences(PLAIN_PREFS_NAME, Context.MODE_PRIVATE)

    private val securePrefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            appContext,
            SECURE_PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    fun getServerUrl(): String {
        return plainPrefs.getString(KEY_SERVER_URL, "").orEmpty()
    }

    fun getCfClientId(): String {
        return try {
            securePrefs.getString(KEY_CF_CLIENT_ID, "").orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    fun getCfClientSecret(): String {
        return try {
            securePrefs.getString(KEY_CF_CLIENT_SECRET, "").orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    fun getAccessHeaders(): Map<String, String> {
        return AccessHeadersHelper.buildHeaders(getCfClientId(), getCfClientSecret())
    }

    fun save(serverUrl: String, cfClientId: String, cfClientSecret: String) {
        plainPrefs.edit()
            .putString(KEY_SERVER_URL, serverUrl.trim())
            .apply()
        securePrefs.edit()
            .putString(KEY_CF_CLIENT_ID, cfClientId.trim())
            .putString(KEY_CF_CLIENT_SECRET, cfClientSecret.trim())
            .apply()
    }

    companion object {
        private const val PLAIN_PREFS_NAME = "tripexpense_connection"
        private const val SECURE_PREFS_NAME = "tripexpense_secure_tokens"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_CF_CLIENT_ID = "cf_access_client_id"
        private const val KEY_CF_CLIENT_SECRET = "cf_access_client_secret"
    }
}
