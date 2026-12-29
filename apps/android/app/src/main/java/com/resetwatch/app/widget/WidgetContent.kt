package com.resetwatch.app.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceComposable
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.ContentScale
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.text.FontFamily
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.resetwatch.app.R
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.PrefsStore
import com.resetwatch.app.data.ResetPreferences
import com.resetwatch.app.data.ResetTarget
import com.resetwatch.app.data.TimerStyle
import com.resetwatch.app.data.elapsedTime
import com.resetwatch.app.data.line
import com.resetwatch.app.data.mood
import com.resetwatch.app.ui.MainActivity
import com.resetwatch.app.worker.ResetPollWorker
import java.time.Instant

abstract class ResetGlanceWidget : GlanceAppWidget() {
    final override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = PrefsStore(context)
        val initial = prefs.read()
        provideContent {
            val state by prefs.state.collectAsState(initial)
            Content(state, Instant.now())
        }
    }

    @Composable
    @GlanceComposable
    protected abstract fun Content(state: ResetPreferences, now: Instant)
}

abstract class ResetGlanceReceiver : GlanceAppWidgetReceiver() {
    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        ResetPollWorker.schedule(context, PrefsStore.DEFAULT_POLL_INTERVAL)
        ResetPollWorker.refresh(context)
    }
}

internal val Violet = ColorProvider(Color(0xFF7C3AED))
internal val Ink = ColorProvider(Color(0xFF1E1B3A))
internal val Mint = ColorProvider(Color(0xFF087D61))
internal val Muted = ColorProvider(Color(0xFF645B80))

internal fun GlanceModifier.widgetSurface() = fillMaxSize().appWidgetBackground()
    .background(ImageProvider(R.drawable.widget_cloud)).clickable(actionStartActivity<MainActivity>())

internal fun GlanceModifier.pearl() = background(ImageProvider(R.drawable.widget_pearl))

@Composable
@GlanceComposable
internal fun RefreshControl(size: Dp = 32.dp) {
    Box(
        GlanceModifier.size(size).pearl().clickable(actionRunCallback<RefreshWidgetAction>()),
        contentAlignment = Alignment.Center,
    ) {
        Image(ImageProvider(R.drawable.ic_refresh), "刷新额度状态", GlanceModifier.size(19.dp))
    }
}

@Composable
@GlanceComposable
internal fun WidgetLabel(value: String, size: Int, color: ColorProvider = Ink, bold: Boolean = false, maxLines: Int = 1) {
    Text(value, maxLines = maxLines, style = TextStyle(
        color = color, fontSize = size.sp, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
    ))
}

@Composable
@GlanceComposable
internal fun WidgetQuota(label: String) {
    Text(label, maxLines = 1, style = TextStyle(
        color = Violet, fontSize = 9.sp, fontWeight = FontWeight.Medium, fontFamily = FontFamily.Monospace,
    ))
}

internal fun widgetQuotaLabel(state: ResetPreferences, target: ResetTarget): String? {
    val quota = state.quota(target) ?: return null
    return listOfNotNull(
        quota.fiveHour?.let { "5h ${it.percentLabel}" },
        quota.weekly?.let { "周 ${it.percentLabel}" },
    ).joinToString(" · ").takeIf { it.isNotEmpty() }
}

@Composable
@GlanceComposable
internal fun WidgetSpeech(state: ResetPreferences, target: ResetTarget, now: Instant, maxLines: Int = 1) {
    val mood = state.snapshot?.get(target).mood(now)
    WidgetLabel(target.line(mood, state.codexName, state.agyName), 9, Muted, maxLines = maxLines)
}

@Composable
@GlanceComposable
internal fun WidgetAvatar(state: ResetPreferences, target: ResetTarget, now: Instant, size: Dp) {
    val mood = state.snapshot?.get(target).mood(now)
    val path = state.avatars[target]
    val image = remember(path, state.avatarRevision, state.pack, target, mood) {
        WidgetMascotResolver.image(path, state.pack, target, mood)
    }
    Image(
        image,
        contentDescription = state.characterName(target),
        modifier = GlanceModifier.size(size).padding(1.dp),
        contentScale = ContentScale.Fit,
    )
}

internal fun widgetTimer(state: ResetPreferences, target: ResetTarget, now: Instant, compact: Boolean): String {
    val status = state.snapshot?.get(target)
    val prefix = if (status.mood(now) == Mood.SPARKLE) "✨ " else ""
    return prefix + elapsedTime(status?.latestReset?.resetAt, now, if (compact) TimerStyle.COMPACT else TimerStyle.WIDGET)
}
