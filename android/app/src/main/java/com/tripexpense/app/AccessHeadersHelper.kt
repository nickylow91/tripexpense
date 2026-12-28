package com.tripexpense.app

import org.json.JSONObject

object AccessHeadersHelper {
    const val HEADER_CLIENT_ID = "CF-Access-Client-Id"
    const val HEADER_CLIENT_SECRET = "CF-Access-Client-Secret"

    fun buildHeaders(clientId: String?, clientSecret: String?): Map<String, String> {
        val id = clientId?.trim().orEmpty()
        val secret = clientSecret?.trim().orEmpty()
        if (id.isEmpty() || secret.isEmpty()) {
            return emptyMap()
        }
        return linkedMapOf(
            HEADER_CLIENT_ID to id,
            HEADER_CLIENT_SECRET to secret
        )
    }

    fun toJson(headers: Map<String, String>): String {
        if (headers.isEmpty()) return "{}"
        val obj = JSONObject()
        for ((key, value) in headers) {
            obj.put(key, value)
        }
        return obj.toString()
    }

    /**
     * Only intercept safe idempotent GET/HEAD requests targeting the exact same origin
     * as the configured TripExpense server when Cloudflare Access credentials are present.
     */
    fun shouldInterceptGetRequest(
        method: String?,
        serverOrigin: String?,
        requestUrl: String?,
        headers: Map<String, String>
    ): Boolean {
        if (headers.isEmpty()) return false
        val upper = method?.uppercase() ?: return false
        if (upper != "GET" && upper != "HEAD") return false
        return ServerUrlValidator.isSameOrigin(serverOrigin, requestUrl)
    }
}
