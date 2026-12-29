package com.resetwatch.app.data

import java.io.IOException
import java.time.Instant
import java.time.format.DateTimeParseException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal class ResetApiClient(private val http: OkHttpClient = defaultHttpClient()) {
    suspend fun fetch(proxyUrl: String): UnifiedSnapshot = coroutineScope {
        val proxy = if (proxyUrl.isBlank()) null else trySource {
            parseProxySnapshot(get("${proxyUrl.trimEnd('/')}/api/status"))
        }
        if (proxy?.codex != null && proxy.agy != null) return@coroutineScope proxy

        val codex = async {
            proxy?.codex ?: trySource { primary(ResetTarget.CODEX, "https://tibosay.com/api/codex/v1", "tibosay.com") }
                ?: trySource { fallbackCodex(get("https://didcodexreset.com/api/status.json")) }
        }
        val agy = async {
            proxy?.agy ?: trySource { primary(ResetTarget.AGY, "https://agyresets.com/api/v1", "agyresets.com") }
        }
        val codexStatus = codex.await()
        val agyStatus = agy.await()
        UnifiedSnapshot(Instant.now(), codexStatus, agyStatus, buildSet {
            if (codexStatus == null) add(ResetTarget.CODEX)
            if (agyStatus == null) add(ResetTarget.AGY)
        })
    }

    suspend fun fetchQuota(url: String, token: String): QuotaSnapshot? = trySource {
        parseQuotaSnapshot(get("${url.trimEnd('/')}/api/quota", token))
    }

    private suspend fun get(url: String, token: String = ""): JSONObject = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(url).header("Accept", "application/json").apply {
            if (token.isNotBlank()) header("Authorization", "Bearer $token")
        }.build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
            JSONObject(response.body?.string() ?: throw IOException("Empty response"))
        }
    }

    private suspend fun primary(target: ResetTarget, base: String, source: String): TargetStatus = coroutineScope {
        val historyRequest = async { trySource { get("$base/resets").getJSONArray("data") } }
        val data = get("$base/status").getJSONObject("data")
        if (!data.has("latest_reset")) throw JSONException("Missing latest_reset")
        val latest = if (data.isNull("latest_reset")) null else
            directEvent(data.getJSONObject("latest_reset"), target) ?: throw JSONException("Invalid latest reset")
        val scheduled = data.optJSONObject("scheduled_reset")?.let { directEvent(it, target, true) }
        val history = historyRequest.await()?.objects().orEmpty()
            .filter {
                val state = it.string("status")
                state !in listOf("scheduled", "cancelled", "canceled") && it.string("kind") != "reset_scheduled" &&
                    (state != null || it.instant("scheduled_for") == null)
            }
            .mapNotNull { directEvent(it, target) }
        TargetStatus(
            latest, scheduled, (listOfNotNull(latest) + history).normalizedHistory(),
            data.optJSONObject("stats")?.toStats(),
            data.optJSONObject("oracle")?.toOracle(), source, Instant.now(),
        )
    }

    private fun directEvent(json: JSONObject, target: ResetTarget, scheduled: Boolean = false): ResetEventItem? {
        val source = json.optJSONObject("source")
        return ResetEventItem(
            id = json.string("id") ?: return null,
            target = target,
            announcedAt = json.instant("announced_at") ?: return null,
            scheduledFor = json.instant("scheduled_for"),
            kind = json.string("reset_type", "kind"),
            trigger = json.string("trigger"),
            text = json.string("text"),
            textZh = json.string("text_zh") ?: json.optJSONObject("translations")?.string("zh"),
            sourceUrl = source?.string("url"),
            sourceAuthor = source?.string("author"),
            scheduled = scheduled,
        )
    }

    private fun fallbackCodex(json: JSONObject): TargetStatus {
        val monitor = json.optJSONObject("monitor")
        if (monitor?.string("status")?.let { it != "ok" } == true) {
            throw JSONException("Fallback monitor unavailable")
        }
        val events = json.getJSONArray("events").objects().mapNotNull { event ->
            val kind = event.string("kind")
            if (kind != "reset_completed" && kind != "reset_scheduled") return@mapNotNull null
            val scheduled = kind == "reset_scheduled"
            val source = event.optJSONObject("source")
            ResetEventItem(
                id = source?.string("postId") ?: event.string("signalId") ?: return@mapNotNull null,
                target = ResetTarget.CODEX,
                announcedAt = event.instant("announcedAt") ?: return@mapNotNull null,
                scheduledFor = if (scheduled) event.instant("effectiveAt") else null,
                kind = event.string("resetType"),
                text = event.string("text"),
                sourceUrl = source?.string("url"),
                sourceAuthor = source?.string("handle") ?: event.optJSONObject("author")?.string("handle"),
                scheduled = scheduled,
                effectiveAt = if (scheduled) null else event.instant("effectiveAt"),
            )
        }
        val history = events.filterNot { it.scheduled }.normalizedHistory()
        val latest = history.firstOrNull()
        if (latest == null && events.isEmpty() && json.getJSONArray("events").length() > 0) {
            throw JSONException("No recognized Codex events")
        }
        val scheduled = events.filter { it.scheduled && (latest == null || it.announcedAt > latest.announcedAt) }
            .maxByOrNull { it.announcedAt }
        return TargetStatus(latest, scheduled, history, null, null, "didcodexreset.com", Instant.now())
    }
}

private fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(6, TimeUnit.SECONDS)
    .readTimeout(8, TimeUnit.SECONDS)
    .callTimeout(12, TimeUnit.SECONDS)
    .build()

private suspend fun <T> trySource(block: suspend () -> T): T? = try {
    block()
} catch (_: IOException) {
    null
} catch (_: JSONException) {
    null
} catch (_: IllegalArgumentException) {
    null
}

internal fun validProxyUrl(value: String): Boolean {
    if (value.isBlank()) return true
    val url = value.toHttpUrlOrNull() ?: return false
    return url.isHttps && url.username.isEmpty() && url.password.isEmpty() &&
        url.query == null && url.fragment == null
}

internal fun List<ResetEventItem>.normalizedHistory(): List<ResetEventItem> =
    distinctBy { it.identity }.sortedByDescending { it.resetAt }.take(40)

internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull { optJSONObject(it) }

internal fun JSONObject.string(vararg keys: String): String? = keys.firstNotNullOfOrNull { key ->
    opt(key)?.takeUnless { it == JSONObject.NULL || it is JSONObject || it is JSONArray }
        ?.toString()?.takeIf { it.isNotBlank() }
}

internal fun JSONObject.instant(vararg keys: String): Instant? = string(*keys)?.let {
    try {
        Instant.parse(it)
    } catch (_: DateTimeParseException) {
        it.toLongOrNull()?.let(Instant::ofEpochMilli)
    }
}

internal fun JSONObject.number(vararg keys: String): Double? =
    string(*keys)?.toDoubleOrNull()?.takeIf { it.isFinite() }

internal fun JSONObject.toStats() = ResetStats(
    number("total", "totalResets")?.toInt(), number("avgIntervalDays", "avg_interval_days"),
    number("daysSinceLast", "days_since_last"), number("hoursSinceLast", "hours_since_last"),
)

internal fun JSONObject.toOracle() =
    ResetOracle(number("chance6h"), number("chance24h"), string("tiboWorkLabelZh"))
