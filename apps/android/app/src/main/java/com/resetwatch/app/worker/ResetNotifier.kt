package com.resetwatch.app.worker

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.resetwatch.app.R
import com.resetwatch.app.data.ResetEventItem
import com.resetwatch.app.data.localLabel
import com.resetwatch.app.ui.MainActivity

internal object ResetNotifier {
    private const val CHANNEL = "reset_alerts"

    fun createChannel(context: Context) {
        val channel = NotificationChannel(CHANNEL, "额度重置提醒", NotificationManager.IMPORTANCE_HIGH)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun post(context: Context, event: ResetEventItem, characterName: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        createChannel(context)
        val targetLabel = "${event.target.title} · $characterName"
        val title = if (event.scheduled) "✦ $targetLabel 额度重置预告"
            else "✨ $targetLabel 额度已重置"
        val time = event.scheduledFor?.localLabel()?.let { "预告时间 $it\n" }.orEmpty()
        val body = time + event.summaryZh
        val id = "${event.target.name}:${event.scheduled}:${event.identity}".hashCode()
        val content = Intent(context, MainActivity::class.java)
            .setAction(MainActivity.OPEN_POST_ACTION)
            .setData(event.sourceUrl?.let(Uri::parse))
        val tap = PendingIntent.getActivity(context, id, content, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        try {
            manager.notify(id, notification)
        } catch (_: SecurityException) {
            // Permission may be revoked between the initial check and posting.
        }
    }
}
