package com.resetwatch.app.data

import java.time.Instant
import org.json.JSONException
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuotaSnapshotTest {
    @Test
    fun parsesBothAgentsAndRoundTripsThroughTheCache() {
        val snapshot = parseQuotaSnapshot(JSONObject("""
            {
              "fetchedAt": "2026-12-29T09:30:00.000Z",
              "codex": {
                "available": true,
                "status": "ok",
                "planType": "plus",
                "fiveHour": {
                  "remainingPercent": 98, "usedPercent": 2, "windowMinutes": 300,
                  "resetsAt": "2026-12-29T14:26:19.000Z", "resetCountdown": "4小时56分"
                },
                "weekly": { "remainingPercent": 88, "usedPercent": 12, "windowMinutes": 10080 }
              },
              "agy": {
                "available": true,
                "status": "ok",
                "planType": "pro",
                "fiveHour": { "remainingPercent": 85 },
                "weekly": { "remainingPercent": 46.5 }
              }
            }
        """.trimIndent()))

        val codex = requireNotNull(snapshot[ResetTarget.CODEX])
        val agy = requireNotNull(snapshot[ResetTarget.AGY])
        assertEquals(Instant.parse("2026-12-29T09:30:00Z"), snapshot.fetchedAt)
        assertTrue(codex.available)
        assertEquals("ok", codex.status)
        assertEquals("plus", codex.planType)
        assertEquals(QuotaWindow(98.0, 2.0, 300, Instant.parse("2026-12-29T14:26:19Z"), "4小时56分"), codex.fiveHour)
        assertEquals(QuotaWindow(88.0, 12.0, 10080), codex.weekly)
        assertEquals("pro", agy.planType)
        assertEquals(QuotaWindow(85.0), agy.fiveHour)
        assertEquals(QuotaWindow(46.5), agy.weekly)
        assertEquals(snapshot, parseQuotaSnapshot(JSONObject(snapshot.toJson().toString())))
    }

    @Test
    fun missingAgentAndMalformedWindowLeaveTheValidWindowUsable() {
        val snapshot = parseQuotaSnapshot(JSONObject("""
            {
              "fetchedAt": "2026-12-29T09:30:00Z",
              "codex": {
                "available": true,
                "fiveHour": { "remainingPercent": 105 },
                "weekly": { "remainingPercent": 0, "resetsAt": "invalid", "windowMinutes": -1 }
              }
            }
        """.trimIndent()))

        assertNull(snapshot.agy)
        assertNull(snapshot.codex?.fiveHour)
        assertEquals(QuotaWindow(0.0), snapshot.codex?.weekly)
        assertEquals("0%", snapshot.codex?.weekly?.percentLabel)
        assertEquals(snapshot, parseQuotaSnapshot(snapshot.toJson()))
    }

    @Test
    fun hidesUnconfiguredAndUnavailableQuotas() {
        val snapshot = parseQuotaSnapshot(JSONObject("""
            {
              "fetchedAt": "2026-12-29T09:30:00Z",
              "codex": { "available": true, "fiveHour": {} },
              "agy": { "available": false, "status": "ok", "weekly": { "remainingPercent": 91 } }
            }
        """.trimIndent()))
        val unconfigured = ResetPreferences(quotaSnapshot = snapshot)
        val configured = unconfigured.copy(quotaSyncUrl = "https://example.workers.dev")

        assertNull(unconfigured.quota(ResetTarget.CODEX))
        assertNull(configured.quota(ResetTarget.CODEX)?.fiveHour)
        assertFalse(requireNotNull(snapshot.agy).available)
        assertNull(configured.quota(ResetTarget.AGY))
    }

    @Test
    fun acceptsWorkerStatusWhenTheAvailabilityFlagIsOmitted() {
        val snapshot = parseQuotaSnapshot(JSONObject("""
            {
              "fetchedAt": "2026-12-29T09:30:00Z",
              "codex": { "status": "ok", "fiveHour": { "remainingPercent": 98 } },
              "agy": { "status": "unauthenticated", "weekly": null }
            }
        """.trimIndent()))
        val preferences = ResetPreferences(
            quotaSyncUrl = "https://example.workers.dev",
            quotaSnapshot = snapshot,
        )

        assertEquals("98%", preferences.quota(ResetTarget.CODEX)?.fiveHour?.percentLabel)
        assertNull(preferences.quota(ResetTarget.AGY))
    }

    @Test(expected = JSONException::class)
    fun rejectsPayloadWithoutSnapshotTimestamp() {
        parseQuotaSnapshot(JSONObject("""{"error": "unavailable"}"""))
    }
}
