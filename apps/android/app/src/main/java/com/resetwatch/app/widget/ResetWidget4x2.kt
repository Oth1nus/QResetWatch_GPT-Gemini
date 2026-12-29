package com.resetwatch.app.widget

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.GlanceComposable
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.appwidget.SizeMode
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.ResetPreferences
import com.resetwatch.app.data.ResetTarget
import com.resetwatch.app.data.badge
import com.resetwatch.app.data.localLabel
import com.resetwatch.app.data.mood
import java.time.Instant

class ResetWidget4x2 : ResetGlanceWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(DpSize(220.dp, 110.dp), DpSize(290.dp, 110.dp)))

    @Composable
    @GlanceComposable
    override fun Content(state: ResetPreferences, now: Instant) {
        val wide = LocalSize.current.width >= 290.dp
        Column(GlanceModifier.widgetSurface().padding(5.dp)) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                WidgetLabel("✦ ResetWatch", 15, Violet, bold = true)
                Spacer(GlanceModifier.defaultWeight())
                val sync = listOfNotNull(state.snapshot?.codex?.syncedAt, state.snapshot?.agy?.syncedAt)
                    .maxOrNull()?.localLabel("HH:mm")
                val label = when {
                    state.snapshot?.unavailable?.isNotEmpty() == true -> "同步有延迟"
                    sync != null -> "同步 $sync"
                    else -> "待同步"
                }
                WidgetLabel(label, 10, Muted)
                Spacer(GlanceModifier.width(5.dp))
                RefreshControl(24.dp)
            }
            Spacer(GlanceModifier.height(3.dp))
            Row(GlanceModifier.fillMaxWidth().defaultWeight()) {
                ResetTarget.entries.forEachIndexed { index, target ->
                    if (index > 0) Spacer(GlanceModifier.width(6.dp))
                    val status = state.snapshot?.get(target)
                    val fresh = status.mood(now) == Mood.SPARKLE
                    val quotaLabel = widgetQuotaLabel(state, target)
                    Column(
                        GlanceModifier.defaultWeight().fillMaxHeight().pearl().padding(horizontal = 3.dp, vertical = 2.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        WidgetLabel("${target.title} · ${state.characterName(target)}", 11, Ink, bold = true)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            WidgetAvatar(state, target, now, if (wide) 32.dp else 26.dp)
                            Spacer(GlanceModifier.width(2.dp))
                            Column {
                                if (quotaLabel != null) WidgetLabel(status.badge(now), 10, if (fresh) Mint else Violet)
                                WidgetLabel(widgetTimer(state, target, now, false),
                                    if (wide) 15 else 12, if (fresh) Mint else Ink, bold = true)
                                if (quotaLabel == null) WidgetLabel(status.badge(now), 10, if (fresh) Mint else Violet)
                            }
                        }
                        if (quotaLabel != null) WidgetQuota(quotaLabel)
                        WidgetSpeech(state, target, now, maxLines = if (quotaLabel == null) 2 else 1)
                    }
                }
            }
        }
    }
}

class ResetWidget4x2Receiver : ResetGlanceReceiver() {
    override val glanceAppWidget = ResetWidget4x2()
}
