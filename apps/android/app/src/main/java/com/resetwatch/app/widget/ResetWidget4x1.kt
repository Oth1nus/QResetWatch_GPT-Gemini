package com.resetwatch.app.widget

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.glance.GlanceComposable
import androidx.glance.GlanceModifier
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.layout.width
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.ResetPreferences
import com.resetwatch.app.data.ResetTarget
import com.resetwatch.app.data.mood
import java.time.Instant

class ResetWidget4x1 : ResetGlanceWidget() {
    @Composable
    @GlanceComposable
    override fun Content(state: ResetPreferences, now: Instant) {
        Row(GlanceModifier.widgetSurface().padding(2.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(GlanceModifier.fillMaxSize().pearl().padding(horizontal = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                ResetTarget.entries.forEachIndexed { index, target ->
                    if (index > 0) {
                        WidgetLabel("|", 13, Muted)
                        Spacer(GlanceModifier.width(5.dp))
                    }
                    val color = if (state.snapshot?.get(target).mood(now) == Mood.SPARKLE) Mint else Ink
                    Column(GlanceModifier.defaultWeight()) {
                        WidgetLabel("${target.title} · ${state.characterName(target)}", 10, Violet, bold = true)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            WidgetAvatar(state, target, now, 22.dp)
                            Spacer(GlanceModifier.width(3.dp))
                            Column {
                                WidgetLabel(widgetTimer(state, target, now, true), 12, color, bold = true)
                                WidgetSpeech(state, target, now)
                            }
                        }
                    }
                }
                RefreshControl(28.dp)
            }
        }
    }
}

class ResetWidget4x1Receiver : ResetGlanceReceiver() {
    override val glanceAppWidget = ResetWidget4x1()
}
