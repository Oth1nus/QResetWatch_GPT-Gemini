package com.resetwatch.app.data

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

internal const val DEFAULT_CODEX_NAME = "GPT"
internal const val DEFAULT_AGY_NAME = "Gemini"
internal const val MAX_CHARACTER_NAME_LENGTH = 16

internal fun String.limitCharacterName(): String =
    substring(0, offsetByCodePoints(0, codePointCount(0, length).coerceAtMost(MAX_CHARACTER_NAME_LENGTH)))

internal fun String.normalizedCharacterName(default: String): String =
    trim().limitCharacterName().trimEnd().ifEmpty { default }

enum class ResetTarget(val title: String, val speaker: String) {
    CODEX("Codex", "Tibo"),
    AGY("AGY", "Mohan")
}

enum class MascotPack(val key: String, val label: String) {
    PACK1_CHIBI("pack1", "套装 1"),
    PACK2_PURPLE("pack2", "套装 2"),
    PACK3_ZIP("pack3", "套装 3")
}

enum class Mood { SPARKLE, HAPPY, IDLE, SLEEPY }

data class ResetEventItem(
    val id: String,
    val target: ResetTarget,
    val announcedAt: Instant,
    val scheduledFor: Instant? = null,
    val kind: String? = null,
    val trigger: String? = null,
    val text: String? = null,
    val textZh: String? = null,
    val sourceUrl: String? = null,
    val sourceAuthor: String? = null,
    val scheduled: Boolean = false,
    val effectiveAt: Instant? = null,
) {
    val resetAt: Instant get() = effectiveAt ?: announcedAt
    val identity: String get() = sourceUrl?.let { Regex("/status/(\\d+)").find(it)?.groupValues?.get(1) } ?: id
    val summaryZh: String get() = textZh ?: when {
        scheduled -> "${target.speaker} 发布了 ${target.title} 额度重置预告。"
        target == ResetTarget.AGY && (trigger == "celebration" || kind == "celebration") -> "Mohan 宣布了一次庆祝活动额度重置。"
        else -> "${target.speaker} 宣布 ${target.title} 额度已重置。"
    }
}

data class ResetStats(
    val total: Int? = null,
    val avgIntervalDays: Double? = null,
    val daysSinceLast: Double? = null,
    val hoursSinceLast: Double? = null,
)

data class ResetOracle(val chance6h: Double?, val chance24h: Double?, val tiboWorkLabelZh: String?)

data class TargetStatus(
    val latestReset: ResetEventItem?,
    val scheduledReset: ResetEventItem?,
    val history: List<ResetEventItem>,
    val stats: ResetStats?,
    val oracle: ResetOracle?,
    val source: String,
    val syncedAt: Instant,
)

data class UnifiedSnapshot(
    val fetchedAt: Instant,
    val codex: TargetStatus?,
    val agy: TargetStatus?,
    val unavailable: Set<ResetTarget> = emptySet(),
) {
    operator fun get(target: ResetTarget): TargetStatus? = when (target) {
        ResetTarget.CODEX -> codex
        ResetTarget.AGY -> agy
    }
}

data class QuotaWindow(
    val remainingPercent: Double,
    val usedPercent: Double? = null,
    val windowMinutes: Int? = null,
    val resetsAt: Instant? = null,
    val resetCountdown: String? = null,
) {
    val percentLabel: String get() = "${remainingPercent.roundToInt()}%"
}

data class AgentQuota(
    val available: Boolean,
    val status: String? = null,
    val planType: String? = null,
    val fiveHour: QuotaWindow? = null,
    val weekly: QuotaWindow? = null,
)

data class QuotaSnapshot(
    val fetchedAt: Instant,
    val codex: AgentQuota? = null,
    val agy: AgentQuota? = null,
) {
    operator fun get(target: ResetTarget): AgentQuota? = when (target) {
        ResetTarget.CODEX -> codex
        ResetTarget.AGY -> agy
    }
}

fun TargetStatus?.mood(now: Instant): Mood {
    if (this == null) return Mood.IDLE
    val reset = latestReset ?: return if (activeSchedule(now) != null) Mood.HAPPY else Mood.IDLE
    val age = Duration.between(reset.resetAt, now)
    return when {
        age.isNegative -> Mood.IDLE
        age <= Duration.ofHours(6) -> Mood.SPARKLE
        age <= Duration.ofHours(24) || activeSchedule(now) != null -> Mood.HAPPY
        age.toHours() / 24.0 >= (stats?.avgIntervalDays?.takeIf { it > 0 }?.times(1.15) ?: 7.0) -> Mood.SLEEPY
        else -> Mood.IDLE
    }
}

fun TargetStatus.activeSchedule(now: Instant): ResetEventItem? = scheduledReset?.takeIf {
    val time = it.scheduledFor
    time == null || time >= now.minus(Duration.ofHours(6))
}

fun TargetStatus?.badge(now: Instant): String = when {
    this == null -> "待同步"
    mood(now) == Mood.SPARKLE -> "刚刚重置"
    activeSchedule(now) != null -> "已预告"
    else -> "蹲守中"
}

fun ResetTarget.line(
    mood: Mood,
    codexName: String = DEFAULT_CODEX_NAME,
    agyName: String = DEFAULT_AGY_NAME,
): String = when (this) {
    ResetTarget.CODEX -> when (mood) {
        Mood.SPARKLE -> "$codexName 收到信号！Tibo 刚按了重置键。"
        Mood.HAPPY -> "$codexName 在巡逻，有新消息就举爪！"
        Mood.IDLE -> "$codexName 陪你等 Tibo 的下一条消息。"
        Mood.SLEEPY -> "$codexName 打个盹……有重置消息就叫醒我。"
    }
    ResetTarget.AGY -> when (mood) {
        Mood.SPARKLE -> "$agyName 闪闪发光，额度到货啦！"
        Mood.HAPPY -> "$agyName 刚巡视完额度仓库，心情很好！"
        Mood.IDLE -> "$agyName 在等 Mohan 的下一条消息，喵。"
        Mood.SLEEPY -> "$agyName 抱着星星睡着了……"
    }
}

enum class TimerStyle { FULL, WIDGET, COMPACT }

fun elapsedTime(at: Instant?, now: Instant, style: TimerStyle = TimerStyle.FULL): String {
    if (at == null || at > now) return "—"
    val minutes = Duration.between(at, now).toMinutes()
    val hours = minutes / 60
    val days = hours / 24
    return when (style) {
        TimerStyle.COMPACT -> when {
            days > 0 -> "${days}d${hours % 24}h"
            hours > 0 -> "${hours}h${minutes % 60}m"
            else -> "${minutes}m"
        }
        TimerStyle.FULL, TimerStyle.WIDGET -> when {
            days > 0 && style == TimerStyle.WIDGET -> "${days}天${hours % 24}时"
            days > 0 -> "${days}天 ${hours % 24}小时"
            hours > 0 -> "${hours}小时"
            minutes > 0 -> "${minutes}分钟前"
            else -> "刚刚"
        }
    }
}

fun Instant.localLabel(pattern: String = "M月d日 HH:mm"): String =
    DateTimeFormatter.ofPattern(pattern).withZone(ZoneId.systemDefault()).format(this)
