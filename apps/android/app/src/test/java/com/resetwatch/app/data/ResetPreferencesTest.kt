package com.resetwatch.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ResetPreferencesTest {
    @Test
    fun defaultNamesAndIntervalMatchSettings() {
        val preferences = ResetPreferences()
        assertEquals("GPT", preferences.characterName(ResetTarget.CODEX))
        assertEquals("Gemini", preferences.characterName(ResetTarget.AGY))
        assertEquals(15, preferences.intervalMinutes)
        assertEquals(listOf(15, 30, 60), PrefsStore.POLL_INTERVAL_PRESETS)
    }

    @Test
    fun characterNamesAreTrimmedAndLimitedWithoutSplittingEmoji() {
        assertEquals("小星", "  小星  ".normalizedCharacterName(DEFAULT_AGY_NAME))
        val prefix = "星".repeat(15)
        assertEquals("${prefix}✨", "${prefix}✨余".normalizedCharacterName(DEFAULT_AGY_NAME))
        assertEquals("${prefix}🐉", "${prefix}🐉余".normalizedCharacterName(DEFAULT_CODEX_NAME))
        assertEquals("GPT", "   ".normalizedCharacterName(DEFAULT_CODEX_NAME))
        assertEquals("Gemini", "".normalizedCharacterName(DEFAULT_AGY_NAME))
    }

    @Test
    fun eachMoodUsesTheNameOfItsOwnCharacter() {
        val preferences = ResetPreferences(codexName = "小龙", agyName = "小星")
        for (mood in Mood.entries) {
            assertTrue(ResetTarget.CODEX.line(mood).startsWith("GPT "))
            assertTrue(ResetTarget.AGY.line(mood).startsWith("Gemini "))
            assertTrue(ResetTarget.CODEX.line(mood, preferences.codexName, preferences.agyName).startsWith("小龙 "))
            assertTrue(ResetTarget.AGY.line(mood, preferences.codexName, preferences.agyName).startsWith("小星 "))
        }
    }

    @Test
    fun customIntervalAcceptsOnlyTheSupportedRange() {
        assertFalse(14 in PrefsStore.POLL_INTERVAL_RANGE)
        assertTrue(15 in PrefsStore.POLL_INTERVAL_RANGE)
        assertTrue(75 in PrefsStore.POLL_INTERVAL_RANGE)
        assertTrue(720 in PrefsStore.POLL_INTERVAL_RANGE)
        assertFalse(721 in PrefsStore.POLL_INTERVAL_RANGE)
    }
}
