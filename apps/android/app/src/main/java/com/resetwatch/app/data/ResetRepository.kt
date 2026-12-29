package com.resetwatch.app.data

import android.content.Context
import androidx.glance.appwidget.updateAll
import com.resetwatch.app.widget.ResetWidget2x2
import com.resetwatch.app.widget.ResetWidget4x1
import com.resetwatch.app.widget.ResetWidget4x2
import com.resetwatch.app.worker.ResetNotifier
import com.resetwatch.app.worker.ResetPollWorker
import java.io.IOException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal class ResetRepository(context: Context) {
    private val app = context.applicationContext
    private val prefs = PrefsStore(app)

    suspend fun setCharacterNames(codexName: String, agyName: String) {
        prefs.setCharacterNames(codexName, agyName)
        updateWidgets(app)
    }

    suspend fun setInterval(minutes: Int) = intervalLock.withLock {
        if (prefs.read().intervalMinutes == minutes) return@withLock
        prefs.setInterval(minutes)
        ResetPollWorker.schedule(app, minutes, update = true)
        updateWidgets(app)
    }

    suspend fun setQuotaSync(url: String, token: String) {
        prefs.setQuotaSync(url, token)
        ResetPollWorker.refresh(app, replace = true)
        ResetWidget4x2().updateAll(app)
    }

    suspend fun refresh(): Boolean = refreshLock.withLock {
        coroutineScope {
            val initial = prefs.read()
            val quota = initial.quotaSyncUrl.takeIf { it.isNotBlank() }?.let { url ->
                async { api.fetchQuota(url, initial.quotaSyncToken) }
            }
            val incoming = api.fetch(initial.proxyUrl)
            val snapshot = incoming.copy(
                codex = merge(initial.snapshot?.codex, incoming.codex),
                agy = merge(initial.snapshot?.agy, incoming.agy),
            )
            val saved = prefs.saveSnapshot(snapshot, initial.proxyUrl)
            if (saved) recordAnnouncements(initial.snapshot, incoming, prefs.read())
            val quotaSaved = quota?.await()?.let {
                try {
                    prefs.saveQuotaSnapshot(it, initial.quotaSyncUrl, initial.quotaSyncToken)
                } catch (_: IOException) {
                    false
                }
            } ?: false
            if (saved || quotaSaved) updateWidgets(app)
            saved && incoming.unavailable.isEmpty()
        }
    }

    private fun merge(old: TargetStatus?, new: TargetStatus?): TargetStatus? {
        if (old == null || new == null) return new ?: old
        val history = (new.history + old.history).normalizedHistory()
        val latest = listOfNotNull(new.latestReset, old.latestReset).maxByOrNull { it.resetAt }
        val scheduled = new.scheduledReset?.takeIf { latest == null || it.announcedAt >= latest.announcedAt }
        return new.copy(latestReset = latest, scheduledReset = scheduled, history = history)
    }

    private suspend fun recordAnnouncements(
        previous: UnifiedSnapshot?,
        incoming: UnifiedSnapshot,
        settings: ResetPreferences,
    ) {
        val changes = mutableMapOf<String, MutableSet<String>>()
        for (target in ResetTarget.entries) {
            val fresh = incoming[target] ?: continue
            val old = previous?.get(target)
            val completed = (fresh.history + listOfNotNull(fresh.latestReset)).normalizedHistory()
            val scheduled = fresh.activeSchedule(incoming.fetchedAt)
            val previouslyKnown = old?.history.orEmpty().map { it.identity }.toSet()
            for (event in completed.asReversed() + listOfNotNull(scheduled)) {
                val key = PrefsStore.noticeKey(target, event.scheduled)
                if (event.identity in settings.notifiedIds[key].orEmpty()) continue
                val prior = if (event.scheduled) old?.scheduledReset else old?.latestReset
                val cutoff = prior?.announcedAt ?: old?.latestReset?.announcedAt ?: old?.syncedAt
                val covered = if (event.scheduled) {
                    fresh.latestReset?.let { it.identity == event.identity || it.announcedAt > event.announcedAt } == true
                } else {
                    event.identity in previouslyKnown
                }
                if (covered || event.identity == prior?.identity || (cutoff != null && event.announcedAt < cutoff)) continue
                changes.getOrPut(key) { mutableSetOf() }.add(event.identity)
                if (old != null && settings.notificationsEnabled) {
                    ResetNotifier.post(app, event, settings.characterName(target))
                }
            }
        }
        if (changes.isNotEmpty()) prefs.markNotified(changes)
    }

    companion object {
        private val api = ResetApiClient()
        private val refreshLock = Mutex()
        private val intervalLock = Mutex()

        suspend fun updateWidgets(context: Context) {
            ResetWidget4x2().updateAll(context)
            ResetWidget4x1().updateAll(context)
            ResetWidget2x2().updateAll(context)
        }
    }
}
