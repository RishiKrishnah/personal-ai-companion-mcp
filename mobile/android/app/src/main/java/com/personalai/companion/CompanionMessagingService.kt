package com.personalai.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class CompanionMessagingService : ReactNativeFirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    super.onMessageReceived(message)
    val data = message.data
    if (data["type"] != "voice_call") return
    val sessionId = data["session_id"] ?: return
    val title = data["title"]?.takeIf { it.isNotBlank() } ?: "Your companion is calling"
    val mode = data["incoming_mode"] ?: "both"
    showIncomingCall(sessionId, title, mode)
  }

  private fun showIncomingCall(sessionId: String, title: String, mode: String) {
    val manager = getSystemService(NotificationManager::class.java)
    val channelId = "incoming-calls"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        channelId,
        "Incoming companion calls",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Full-screen alerts for incoming Personal AI Companion calls"
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setSound(
          android.provider.Settings.System.DEFAULT_RINGTONE_URI,
          android.media.AudioAttributes.Builder()
            .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 700, 400, 700, 400, 1000)
      }
      manager.createNotificationChannel(channel)
    }

    val fullScreenIntent = Intent(this, IncomingCallActivity::class.java).apply {
      putExtra(IncomingCallActivity.EXTRA_SESSION_ID, sessionId)
      putExtra(IncomingCallActivity.EXTRA_CALL_TITLE, title)
      putExtra(IncomingCallActivity.EXTRA_CALL_MODE, mode)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val fullScreenPendingIntent = PendingIntent.getActivity(
      this,
      sessionId.hashCode(),
      fullScreenIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, channelId)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val notification = builder
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle("Incoming call")
      .setContentText(title)
      .setCategory(Notification.CATEGORY_CALL)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setPriority(Notification.PRIORITY_MAX)
      .setOngoing(true)
      .setAutoCancel(false)
      .setFullScreenIntent(fullScreenPendingIntent, true)
      .setContentIntent(fullScreenPendingIntent)
      .setVibrate(longArrayOf(0, 700, 400, 700, 400, 1000))
      .build()

    manager.notify(sessionId.hashCode(), notification)
  }
}
