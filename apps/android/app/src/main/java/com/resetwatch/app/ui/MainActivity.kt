package com.resetwatch.app.ui

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.lifecycleScope
import com.resetwatch.app.data.PrefsStore
import com.resetwatch.app.worker.ResetNotifier
import com.resetwatch.app.worker.ResetPollWorker
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        ResetNotifier.createChannel(this)
        val preferences = PrefsStore(this)
        lifecycleScope.launch {
            val settings = preferences.read()
            ResetPollWorker.schedule(this@MainActivity, settings.intervalMinutes)
            ResetPollWorker.refresh(this@MainActivity)
        }
        setContent { ResetWatchScreen(preferences) }
        openNotificationLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openNotificationLink(intent)
    }

    private fun openNotificationLink(intent: Intent?) {
        if (intent?.action == OPEN_POST_ACTION) openWebLink(this, intent.dataString)
    }

    companion object {
        const val OPEN_POST_ACTION = "com.resetwatch.app.OPEN_POST"
    }
}

internal fun openWebLink(context: Context, address: String?): Boolean {
    val uri = address?.let(Uri::parse) ?: return false
    if (uri.scheme != "https" || uri.host.isNullOrBlank()) return false
    return try {
        context.startActivity(Intent(Intent.ACTION_VIEW, uri))
        true
    } catch (_: android.content.ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}

internal fun pinWidget(context: Context, receiver: Class<*>): Boolean {
    val manager = AppWidgetManager.getInstance(context)
    return manager.isRequestPinAppWidgetSupported &&
        manager.requestPinAppWidget(ComponentName(context, receiver), null, null)
}
