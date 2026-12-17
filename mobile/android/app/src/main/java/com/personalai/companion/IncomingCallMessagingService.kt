package com.personalai.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class IncomingCallMessagingService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val data = message.data
    if (data["type"] != "voice_call") return

    val sessionId = data["session_id"] ?: return
    val title = data["title"] ?: "Incoming call from Personal AI Companion"
    val body = data["body"] ?: "Your AI companion would like to talk."
    val notificationManager = getSystemService(NotificationManager::class.java)
    val channelId = "companion-incoming-calls"

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        channelId,
        "Incoming companion calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Alerts for incoming Personal AI Companion voice calls"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI, null)
        enableVibration(true)
      }
      notificationManager.createNotificationChannel(channel)
    }

    val callIntent = Intent(this, IncomingCallActivity::class.java).apply {
      putExtra(IncomingCallActivity.EXTRA_SESSION_ID, sessionId)
      putExtra(IncomingCallActivity.EXTRA_TITLE, title)
      putExtra(IncomingCallActivity.EXTRA_BODY, body)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val fullScreenPendingIntent = PendingIntent.getActivity(
      this,
      sessionId.hashCode(),
      callIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val answerIntent = Intent(this, IncomingCallActionReceiver::class.java).apply {
      action = IncomingCallActionReceiver.ACTION_ANSWER
      putExtra(IncomingCallActivity.EXTRA_SESSION_ID, sessionId)
    }
    val declineIntent = Intent(this, IncomingCallActionReceiver::class.java).apply {
      action = IncomingCallActionReceiver.ACTION_DECLINE
      putExtra(IncomingCallActivity.EXTRA_SESSION_ID, sessionId)
    }
    val answerPendingIntent = PendingIntent.getBroadcast(
      this, sessionId.hashCode() + 1, answerIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val declinePendingIntent = PendingIntent.getBroadcast(
      this, sessionId.hashCode() + 2, declineIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val notification = NotificationCompat.Builder(this, channelId)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(title)
      .setContentText(body)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setFullScreenIntent(fullScreenPendingIntent, true)
      .setContentIntent(fullScreenPendingIntent)
      .setOngoing(true)
      .setAutoCancel(false)
      .addAction(0, "Decline", declinePendingIntent)
      .addAction(0, "Answer", answerPendingIntent)
      .build()

    notificationManager.notify(sessionId.hashCode(), notification)
  }
}
