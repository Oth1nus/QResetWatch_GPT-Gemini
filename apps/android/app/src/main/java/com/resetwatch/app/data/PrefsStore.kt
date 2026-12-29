package com.resetwatch.app.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import java.io.IOException
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import org.json.JSONException
import org.json.JSONObject

private val Context.resetWatchStore by preferencesDataStore("resetwatch")

data class ResetPreferences(
    val snapshot: UnifiedSnapshot? = null,
    val pack: MascotPack = MascotPack.PACK1_CHIBI,
    val avatars: Map<ResetTarget, String> = emptyMap(),
    val avatarRevision: Long = 0,
    val proxyUrl: String = "",
    val intervalMinutes: Int = PrefsStore.DEFAULT_POLL_INTERVAL,
    val notificationsEnabled: Boolean = true,
    val notifiedIds: Map<String, Set<String>> = emptyMap(),
    val codexName: String = DEFAULT_CODEX_NAME,
    val agyName: String = DEFAULT_AGY_NAME,
    val quotaSyncUrl: String = "",
    val quotaSyncToken: String = "",
    val quotaSnapshot: QuotaSnapshot? = null,
) {
    fun characterName(target: ResetTarget): String = when (target) {
        ResetTarget.CODEX -> codexName
        ResetTarget.AGY -> agyName
    }

    fun quota(target: ResetTarget): AgentQuota? =
        quotaSnapshot?.get(target)?.takeIf { quotaSyncUrl.isNotBlank() && it.available }
}

internal class PrefsStore(context: Context) {
    private val store = context.applicationContext.resetWatchStore
    private val snapshotKey = stringPreferencesKey("snapshot")
    private val packKey = stringPreferencesKey("mascot_pack")
    private val avatarRevisionKey = longPreferencesKey("avatar_revision")
    private val proxyKey = stringPreferencesKey("proxy_url")
    private val quotaSyncUrlKey = stringPreferencesKey("quota_sync_url")
    private val quotaSyncTokenKey = stringPreferencesKey("quota_sync_token")
    private val quotaJsonKey = stringPreferencesKey("quota_json")
    private val intervalKey = intPreferencesKey("poll_interval")
    private val codexNameKey = stringPreferencesKey("codex_name")
    private val agyNameKey = stringPreferencesKey("agy_name")
    private val notificationsKey = booleanPreferencesKey("notifications")

    val state = store.data.catch { error ->
        if (error is IOException) emit(emptyPreferences()) else throw error
    }.map(::decode).distinctUntilChanged()

    suspend fun read(): ResetPreferences = state.first()

    suspend fun saveSnapshot(snapshot: UnifiedSnapshot, proxyUsed: String): Boolean {
        val encoded = snapshot.toJson().toString()
        val preferences = store.edit {
            if (it[proxyKey].orEmpty() == proxyUsed) it[snapshotKey] = encoded
        }
        return preferences[proxyKey].orEmpty() == proxyUsed
    }

    suspend fun saveQuotaSnapshot(snapshot: QuotaSnapshot, urlUsed: String, tokenUsed: String): Boolean {
        val encoded = snapshot.toJson().toString()
        val preferences = store.edit {
            if (it[quotaSyncUrlKey].orEmpty() == urlUsed && it[quotaSyncTokenKey].orEmpty() == tokenUsed) {
                it[quotaJsonKey] = encoded
            }
        }
        return preferences[quotaSyncUrlKey].orEmpty() == urlUsed &&
            preferences[quotaSyncTokenKey].orEmpty() == tokenUsed
    }

    suspend fun markNotified(ids: Map<String, Set<String>>) {
        store.edit { preferences ->
            ids.forEach { (kind, updated) ->
                val key = notificationKey(kind)
                preferences[key] = (preferences[key].orEmpty() + updated).toList().takeLast(64).toSet()
            }
        }
    }

    suspend fun setPack(pack: MascotPack) { store.edit { it[packKey] = pack.key } }
    suspend fun setCharacterNames(codexName: String, agyName: String) {
        store.edit {
            it[codexNameKey] = codexName.normalizedCharacterName(DEFAULT_CODEX_NAME)
            it[agyNameKey] = agyName.normalizedCharacterName(DEFAULT_AGY_NAME)
        }
    }

    suspend fun setInterval(minutes: Int) {
        require(minutes in POLL_INTERVAL_RANGE)
        store.edit { it[intervalKey] = minutes }
    }
    suspend fun setNotifications(enabled: Boolean) { store.edit { it[notificationsKey] = enabled } }
    suspend fun setProxy(value: String) {
        require(validProxyUrl(value))
        store.edit { it[proxyKey] = value.trim().trimEnd('/') }
    }

    suspend fun setQuotaSync(url: String, token: String) {
        val normalizedUrl = url.trim().trimEnd('/')
        val normalizedToken = token.trim().takeIf { normalizedUrl.isNotBlank() }.orEmpty()
        require(validProxyUrl(normalizedUrl))
        store.edit {
            if (it[quotaSyncUrlKey].orEmpty() != normalizedUrl || it[quotaSyncTokenKey].orEmpty() != normalizedToken) {
                it.remove(quotaJsonKey)
            }
            it[quotaSyncUrlKey] = normalizedUrl
            if (normalizedToken.isEmpty()) it.remove(quotaSyncTokenKey) else it[quotaSyncTokenKey] = normalizedToken
        }
    }

    suspend fun setAvatar(target: ResetTarget, path: String?) {
        store.edit {
            if (path == null) it.remove(avatarKey(target)) else it[avatarKey(target)] = path
            it[avatarRevisionKey] = (it[avatarRevisionKey] ?: 0) + 1
        }
    }

    private fun decode(prefs: Preferences): ResetPreferences {
        val snapshot = prefs[snapshotKey]?.let {
            try {
                parseUnified(JSONObject(it))
            } catch (_: JSONException) {
                null
            }
        }
        val noticeKeys = ResetTarget.entries.flatMap { target ->
            listOf(noticeKey(target, false), noticeKey(target, true))
        }
        val quotaSnapshot = prefs[quotaJsonKey]?.let {
            try {
                parseQuotaSnapshot(JSONObject(it))
            } catch (_: JSONException) {
                null
            }
        }
        return ResetPreferences(
            snapshot = snapshot,
            pack = MascotPack.entries.firstOrNull { it.key == prefs[packKey] } ?: MascotPack.PACK1_CHIBI,
            avatars = ResetTarget.entries.mapNotNull { target -> prefs[avatarKey(target)]?.let { target to it } }.toMap(),
            avatarRevision = prefs[avatarRevisionKey] ?: 0,
            proxyUrl = prefs[proxyKey].orEmpty(),
            intervalMinutes = prefs[intervalKey]?.takeIf { it in POLL_INTERVAL_RANGE } ?: DEFAULT_POLL_INTERVAL,
            notificationsEnabled = prefs[notificationsKey] ?: true,
            notifiedIds = noticeKeys.mapNotNull { key -> prefs[notificationKey(key)]?.let { key to it } }.toMap(),
            codexName = prefs[codexNameKey].orEmpty().normalizedCharacterName(DEFAULT_CODEX_NAME),
            agyName = prefs[agyNameKey].orEmpty().normalizedCharacterName(DEFAULT_AGY_NAME),
            quotaSyncUrl = prefs[quotaSyncUrlKey].orEmpty(),
            quotaSyncToken = prefs[quotaSyncTokenKey].orEmpty(),
            quotaSnapshot = quotaSnapshot,
        )
    }

    private fun avatarKey(target: ResetTarget) = stringPreferencesKey("avatar_${target.name}")
    private fun notificationKey(key: String) = stringSetPreferencesKey("notified_$key")

    companion object {
        const val DEFAULT_POLL_INTERVAL = 15
        val POLL_INTERVAL_RANGE = 15..720
        val POLL_INTERVAL_PRESETS = listOf(DEFAULT_POLL_INTERVAL, 30, 60)
        fun noticeKey(target: ResetTarget, scheduled: Boolean) = "${target.name}_$scheduled"
    }
}
