package com.resetwatch.app.worker

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.resetwatch.app.data.ResetRepository
import java.io.IOException
import java.util.concurrent.TimeUnit

class ResetPollWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val complete = try {
            ResetRepository(applicationContext).refresh()
        } catch (_: IOException) {
            false
        }
        return when {
            complete -> Result.success()
            runAttemptCount < 2 -> Result.retry()
            else -> Result.failure()
        }
    }

    companion object {
        const val REFRESH_WORK = "resetwatch-refresh"
        private const val POLL_WORK = "resetwatch-poll"
        private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun schedule(context: Context, minutes: Int, update: Boolean = false) {
            val request = PeriodicWorkRequestBuilder<ResetPollWorker>(minutes.toLong(), TimeUnit.MINUTES)
                .setConstraints(connected)
                .setInitialDelay(minutes.toLong(), TimeUnit.MINUTES)
                .build()
            val policy = if (update) ExistingPeriodicWorkPolicy.UPDATE else ExistingPeriodicWorkPolicy.KEEP
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(POLL_WORK, policy, request)
        }

        fun refresh(context: Context, replace: Boolean = false) {
            val request = OneTimeWorkRequestBuilder<ResetPollWorker>().setConstraints(connected).build()
            val policy = if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
            WorkManager.getInstance(context).enqueueUniqueWork(REFRESH_WORK, policy, request)
        }
    }
}
