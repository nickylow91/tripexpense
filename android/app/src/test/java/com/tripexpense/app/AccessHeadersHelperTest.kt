package com.tripexpense.app

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AccessHeadersHelperTest {
    @Test
    fun buildHeaders_requiresBothClientIdAndSecret() {
        assertTrue(AccessHeadersHelper.buildHeaders("", "").isEmpty())
        assertTrue(AccessHeadersHelper.buildHeaders("id-only", "").isEmpty())
        assertTrue(AccessHeadersHelper.buildHeaders("   ", "secret-only").isEmpty())

        val headers = AccessHeadersHelper.buildHeaders("  abc.access  ", "  xyz-secret  ")
        assertEquals(2, headers.size)
        assertEquals("abc.access", headers[AccessHeadersHelper.HEADER_CLIENT_ID])
        assertEquals("xyz-secret", headers[AccessHeadersHelper.HEADER_CLIENT_SECRET])

        val parsed = JSONObject(AccessHeadersHelper.toJson(headers))
        assertEquals("abc.access", parsed.getString(AccessHeadersHelper.HEADER_CLIENT_ID))
        assertEquals("xyz-secret", parsed.getString(AccessHeadersHelper.HEADER_CLIENT_SECRET))
    }

    @Test
    fun shouldInterceptGetRequest_scopesStrictlyToSameOriginGetAndHead() {
        val headers = AccessHeadersHelper.buildHeaders("abc.access", "xyz-secret")
        val origin = "https://trip.example.com"

        assertTrue(
            AccessHeadersHelper.shouldInterceptGetRequest("GET", origin, "https://trip.example.com/api/trips", headers)
        )
        assertTrue(
            AccessHeadersHelper.shouldInterceptGetRequest("HEAD", origin, "https://trip.example.com/api/health", headers)
        )
        assertFalse(
            AccessHeadersHelper.shouldInterceptGetRequest("POST", origin, "https://trip.example.com/api/trips", headers)
        )
        assertFalse(
            AccessHeadersHelper.shouldInterceptGetRequest("PUT", origin, "https://trip.example.com/api/trips/1", headers)
        )
        assertFalse(
            AccessHeadersHelper.shouldInterceptGetRequest("DELETE", origin, "https://trip.example.com/api/trips/1", headers)
        )
        assertFalse(
            AccessHeadersHelper.shouldInterceptGetRequest("GET", origin, "https://fonts.googleapis.com/css2", headers)
        )
        assertFalse(
            AccessHeadersHelper.shouldInterceptGetRequest("GET", origin, "https://trip.example.com/api/trips", emptyMap())
        )
    }
}
