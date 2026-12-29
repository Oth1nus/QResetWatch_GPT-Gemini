package com.resetwatch.app.widget

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.glance.GlanceComposable
import androidx.glance.GlanceModifier
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.ResetPreferences
import com.resetwatch.app.data.ResetTarget
import com.resetwatch.app.data.badge
import com.resetwatch.app.data.mood
import java.time.Instant

class ResetWidget2x2 : ResetGlanceWidget() {
    @Composable
    @GlanceComposable
    override fun Content(state: ResetPreferences, now: Instant) {
        Column(GlanceModifier.widgetSurface().padding(5.dp)) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                WidgetLabel("✦ ResetWatch", 11, Violet, bold = true)
                Spacer(GlanceModifier.defaultWeight())
                RefreshControl(24.dp)
            }
            ResetTarget.entries.forEach { target ->
                Spacer(GlanceModifier.height(3.dp))
                val status = state.snapshot?.get(target)
                val color = if (status.mood(now) == Mood.SPARKLE) Mint else Ink
                Row(
                    GlanceModifier.fillMaxWidth().defaultWeight().pearl().padding(horizontal = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    WidgetAvatar(state, target, now, 28.dp)
                    Spacer(GlanceModifier.width(3.dp))
                    Column {
                        WidgetLabel("${target.title} · ${state.characterName(target)}", 10, Muted)
                        WidgetLabel("${widgetTimer(state, target, now, true)} · ${status.badge(now)}", 11, color, bold = true)
                        WidgetSpeech(state, target, now)
                    }
                }
            }
        }
    }
}

class ResetWidget2x2Receiver : ResetGlanceReceiver() {
    override val glanceAppWidget = ResetWidget2x2()
}
