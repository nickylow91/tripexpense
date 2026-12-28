package com.tripexpense.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerUrlValidatorTest {
    @Test
    fun normalizeUrl_acceptsValidHttpAndHttps() {
        assertEquals(
            "http://192.168.1.50:4000",
            ServerUrlValidator.normalizeUrl("  http://192.168.1.50:4000///  ")
        )
        assertEquals(
            "https://trip.example.com",
            ServerUrlValidator.normalizeUrl("HTTPS://TRIP.EXAMPLE.COM:443/")
        )
        assertEquals(
            "http://home.local/tripexpense",
            ServerUrlValidator.normalizeUrl("http://home.local:80/tripexpense/")
        )
    }

    @Test
    fun normalizeUrl_rejectsInvalidSchemesAndHosts() {
        assertNull(ServerUrlValidator.normalizeUrl(""))
        assertNull(ServerUrlValidator.normalizeUrl("   "))
        assertNull(ServerUrlValidator.normalizeUrl("javascript:alert(1)"))
        assertNull(ServerUrlValidator.normalizeUrl("ftp://example.com"))
        assertNull(ServerUrlValidator.normalizeUrl("trip.example.com"))
    }

    @Test
    fun isSameOrigin_checksSchemeHostAndEffectivePort() {
        assertTrue(
            ServerUrlValidator.isSameOrigin(
                "https://trip.example.com",
                "https://trip.example.com:443/api/trips/1"
            )
        )
        assertTrue(
            ServerUrlValidator.isSameOrigin(
                "http://192.168.1.50:4000",
                "http://192.168.1.50:4000/trips/1/balances"
            )
        )
        assertFalse(
            ServerUrlValidator.isSameOrigin(
                "http://192.168.1.50:4000",
                "http://192.168.1.50:4001/api/health"
            )
        )
        assertFalse(
            ServerUrlValidator.isSameOrigin(
                "https://trip.example.com",
                "http://trip.example.com/api/health"
            )
        )
        assertFalse(
            ServerUrlValidator.isSameOrigin(
                "https://trip.example.com",
                "https://evil.example.com/api/health"
            )
        )
    }
}
