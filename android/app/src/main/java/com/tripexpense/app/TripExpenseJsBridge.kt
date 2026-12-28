package com.tripexpense.app

import android.content.Intent
import android.webkit.JavascriptInterface

class TripExpenseJsBridge(
    private val activity: MainActivity,
    private val settingsStore: ConnectionSettingsStore,
    private val currentOriginProvider: () -> String?
) {
    @JavascriptInterface
    fun shareInvite(title: String?, text: String?, url: String?) {
        val shareParts = listOfNotNull(
            text?.trim()?.takeIf { it.isNotEmpty() },
            url?.trim()?.takeIf { it.isNotEmpty() }
        )
        val combined = shareParts.joinToString("\n")
        if (combined.isEmpty()) return

        activity.runOnUiThread {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title?.ifBlank { "TripExpense" } ?: "TripExpense")
                putExtra(Intent.EXTRA_TEXT, combined)
            }
            val chooser = Intent.createChooser(sendIntent, title?.ifBlank { "Share invite link" } ?: "Share invite link")
            activity.startActivity(chooser)
        }
    }

    @JavascriptInterface
    fun openSettings() {
        activity.runOnUiThread {
            activity.openSettingsScreen()
        }
    }

    @JavascriptInterface
    fun getAccessHeadersJson(): String {
        val serverOrigin = ServerUrlValidator.extractOrigin(settingsStore.getServerUrl()) ?: return "{}"
        val activeOrigin = currentOriginProvider() ?: return "{}"
        if (activeOrigin != serverOrigin) return "{}"
        return AccessHeadersHelper.toJson(settingsStore.getAccessHeaders())
    }
}
