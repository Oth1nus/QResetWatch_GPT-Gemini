package com.resetwatch.app.data

import java.time.Instant
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

internal fun parseQuotaSnapshot(root: JSONObject) = QuotaSnapshot(
    fetchedAt = root.instant("fetchedAt") ?: throw JSONException("Quota snapshot missing fetchedAt"),
    codex = root.optJSONObject("codex")?.toAgentQuota(),
    agy = root.optJSONObject("agy")?.toAgentQuota(),
)

private fun JSONObject.toAgentQuota() = AgentQuota(
    available = optBoolean("available", string("status") == "ok"),
    status = string("status"),
    planType = string("planType"),
    fiveHour = optJSONObject("fiveHour")?.toQuotaWindow(),
    weekly = optJSONObject("weekly")?.toQuotaWindow(),
)

private fun JSONObject.toQuotaWindow(): QuotaWindow? {
    val remaining = percent("remainingPercent") ?: return null
    val minutes = number("windowMinutes")
        ?.takeIf { it in 1.0..Int.MAX_VALUE.toDouble() && it % 1 == 0.0 }?.toInt()
    return QuotaWindow(
        remainingPercent = remaining,
        usedPercent = percent("usedPercent"),
        windowMinutes = minutes,
        resetsAt = instant("resetsAt"),
        resetCountdown = string("resetCountdown"),
    )
}

private fun JSONObject.percent(key: String) = number(key)?.takeIf { it in 0.0..100.0 }

internal fun QuotaSnapshot.toJson() = JSONObject()
    .put("fetchedAt", fetchedAt.toString())
    .put("codex", codex?.toJson())
    .put("agy", agy?.toJson())

private fun AgentQuota.toJson() = JSONObject()
    .put("available", available)
    .put("status", status)
    .put("planType", planType)
    .put("fiveHour", fiveHour?.toJson())
    .put("weekly", weekly?.toJson())

private fun QuotaWindow.toJson() = JSONObject()
    .put("remainingPercent", remainingPercent)
    .put("usedPercent", usedPercent)
    .put("windowMinutes", windowMinutes)
    .put("resetsAt", resetsAt?.toString())
    .put("resetCountdown", resetCountdown)

internal fun parseProxySnapshot(root: JSONObject): UnifiedSnapshot {
    val fetchedAt = root.instant("fetchedAt") ?: throw JSONException("Proxy snapshot missing fetchedAt")
    fun target(id: String, platform: ResetTarget): TargetStatus? {
        val payload = root.optJSONObject(id) ?: return null
        if (!payload.optBoolean("ok") || payload.string("id") != id ||
            !payload.has("latestReset") || payload.optJSONArray("history") == null
        ) return null
        return try {
            payload.toTarget(platform, fetchedAt, emptyList())
        } catch (_: JSONException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }
    return UnifiedSnapshot(fetchedAt, target("codex", ResetTarget.CODEX), target("agy", ResetTarget.AGY))
}

internal fun parseUnified(json: JSONObject): UnifiedSnapshot {
    val root = json.optJSONObject("data") ?: json
    val fetchedAt = root.instant("fetchedAt", "generatedAt", "updatedAt") ?: Instant.now()
    val targets = root.optJSONObject("targets") ?: root
    val timeline = root.optJSONArray("timeline")?.objects().orEmpty()
    val unavailable = root.optJSONArray("unavailable") ?: JSONArray()
    return UnifiedSnapshot(
        fetchedAt,
        targets.optJSONObject("codex")?.toTarget(ResetTarget.CODEX, fetchedAt, timeline),
        targets.optJSONObject("agy")?.toTarget(ResetTarget.AGY, fetchedAt, timeline),
        ResetTarget.entries.filter { target -> (0 until unavailable.length()).any {
            unavailable.optString(it).equals(target.name, ignoreCase = true)
        } }.toSet(),
    )
}

private fun JSONObject.toTarget(
    target: ResetTarget,
    fetchedAt: Instant,
    timeline: List<JSONObject>,
): TargetStatus {
    if (!has("latestReset") && !has("latest") && !has("latest_reset")) {
        throw JSONException("Missing latest reset for ${target.name}")
    }
    val latestKey = listOf("latestReset", "latest", "latest_reset").first { has(it) }
    val latest = if (isNull(latestKey)) null else optJSONObject(latestKey)?.toEvent(target)
        ?: throw JSONException("Invalid latest reset for ${target.name}")
    val scheduled = (optJSONObject("scheduledReset") ?: optJSONObject("scheduled") ?: optJSONObject("scheduled_reset"))
        ?.toEvent(target, true)
    val history = (optJSONArray("history") ?: optJSONArray("recentResets") ?: optJSONArray("resets"))
        ?.objects() ?: timeline.filter { it.string("target")?.equals(target.name, true) == true }
    return TargetStatus(
        latest, scheduled,
        (listOfNotNull(latest) + history.mapNotNull { it.toEvent(target) }.filterNot { it.scheduled }).normalizedHistory(),
        optJSONObject("stats")?.toStats(),
        (optJSONObject("oracle") ?: optJSONObject("stats"))?.toOracle()
            ?.takeIf { it.chance6h != null || it.chance24h != null || it.tiboWorkLabelZh != null },
        string("source") ?: string("providerUrl")?.let { java.net.URI.create(it).host }
            ?: string("provider") ?: "Worker",
        instant("syncedAt", "fetchedAt") ?: fetchedAt,
    )
}

private fun JSONObject.toEvent(target: ResetTarget, isScheduled: Boolean = false): ResetEventItem? {
    val source = optJSONObject("source")
    return ResetEventItem(
        id = string("id") ?: return null,
        target = target,
        announcedAt = instant("announcedAt", "announced_at") ?: return null,
        scheduledFor = instant("scheduledFor", "scheduled_for")
            ?: if (isScheduled) instant("effectiveAt") else null,
        kind = string("kind", "type", "resetType", "reset_type"),
        trigger = string("trigger"),
        text = string("text"),
        textZh = string("textZh", "text_zh", "summaryZh") ?: optJSONObject("translations")?.string("zh"),
        sourceUrl = string("sourceUrl", "url") ?: source?.string("url"),
        sourceAuthor = string("sourceAuthor", "author") ?: source?.string("author", "handle"),
        scheduled = isScheduled || optBoolean("scheduled") || string("status", "kind") in
            listOf("scheduled", "reset_scheduled"),
        effectiveAt = if (isScheduled) null else instant("effectiveAt"),
    )
}

internal fun UnifiedSnapshot.toJson() = JSONObject()
    .put("fetchedAt", fetchedAt.toString())
    .put("codex", codex?.toJson() ?: JSONObject.NULL)
    .put("agy", agy?.toJson() ?: JSONObject.NULL)
    .put("unavailable", JSONArray(unavailable.map { it.name }))

private fun TargetStatus.toJson() = JSONObject()
    .put("latestReset", latestReset?.toJson() ?: JSONObject.NULL)
    .put("scheduledReset", scheduledReset?.toJson() ?: JSONObject.NULL)
    .put("history", JSONArray(history.map { it.toJson() }))
    .put("stats", stats?.let {
        JSONObject().put("total", it.total).put("avgIntervalDays", it.avgIntervalDays)
            .put("daysSinceLast", it.daysSinceLast).put("hoursSinceLast", it.hoursSinceLast)
    })
    .put("oracle", oracle?.let {
        JSONObject().put("chance6h", it.chance6h).put("chance24h", it.chance24h)
            .put("tiboWorkLabelZh", it.tiboWorkLabelZh)
    })
    .put("source", source)
    .put("syncedAt", syncedAt.toString())

private fun ResetEventItem.toJson() = JSONObject()
    .put("id", id).put("announcedAt", announcedAt.toString())
    .put("scheduledFor", scheduledFor?.toString()).put("kind", kind).put("trigger", trigger)
    .put("text", text).put("textZh", textZh).put("sourceUrl", sourceUrl).put("sourceAuthor", sourceAuthor)
    .put("scheduled", scheduled).put("effectiveAt", effectiveAt?.toString())
