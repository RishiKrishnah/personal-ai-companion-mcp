package com.personalai.companion

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class IncomingCallActivity : Activity() {
  companion object {
    const val EXTRA_SESSION_ID = "call_session_id"
    const val EXTRA_CALL_TITLE = "call_title"
    const val EXTRA_CALL_MODE = "call_mode"
  }

  private var ringtone: Ringtone? = null
  private var sessionId: String = ""
  private var callTitle: String = "Your companion is calling"

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
          WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
      )
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    sessionId = intent.getStringExtra(EXTRA_SESSION_ID).orEmpty()
    callTitle = intent.getStringExtra(EXTRA_CALL_TITLE) ?: callTitle
    if (sessionId.isBlank()) {
      finish()
      return
    }
    renderCallScreen()
    startRinging()
  }

  private fun renderCallScreen() {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(36, 48, 36, 48)
      setBackgroundColor(Color.rgb(13, 20, 34))
    }

    val brand = TextView(this).apply {
      text = "PERSONAL AI COMPANION"
      setTextColor(Color.rgb(157, 183, 255))
      textSize = 12f
      letterSpacing = 0.18f
      gravity = Gravity.CENTER
    }
    val avatar = TextView(this).apply {
      text = "AI"
      textSize = 38f
      setTypeface(null, Typeface.BOLD)
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
      setBackgroundColor(Color.rgb(38, 60, 104))
      val size = (112 * resources.displayMetrics.density).toInt()
      layoutParams = LinearLayout.LayoutParams(size, size).apply {
        topMargin = 56
        bottomMargin = 32
        gravity = Gravity.CENTER_HORIZONTAL
      }
    }
    val heading = TextView(this).apply {
      text = "Incoming call"
      textSize = 27f
      setTypeface(null, Typeface.BOLD)
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
    }
    val subtitle = TextView(this).apply {
      text = callTitle
      textSize = 17f
      setTextColor(Color.rgb(190, 204, 226))
      gravity = Gravity.CENTER
      setPadding(0, 12, 0, 0)
    }
    val spacer = LinearLayout(this).apply {
      layoutParams = LinearLayout.LayoutParams(1, 0, 1f)
    }
    val answer = Button(this).apply {
      text = "Answer"
      textSize = 17f
      setTextColor(Color.WHITE)
      setBackgroundColor(Color.rgb(35, 166, 100))
      setOnClickListener { openApp("accept") }
    }
    val decline = Button(this).apply {
      text = "Decline"
      textSize = 17f
      setTextColor(Color.WHITE)
      setBackgroundColor(Color.rgb(210, 65, 75))
      setOnClickListener { openApp("decline") }
    }
    val buttonParams = LinearLayout.LayoutParams(
      LinearLayout.LayoutParams.MATCH_PARENT,
      (58 * resources.displayMetrics.density).toInt()
    ).apply { bottomMargin = 16 }

    root.addView(brand)
    root.addView(avatar)
    root.addView(heading)
    root.addView(subtitle)
    root.addView(spacer)
    root.addView(answer, buttonParams)
    root.addView(decline, buttonParams)
    setContentView(root)
  }

  private fun openApp(action: String) {
    stopRinging()
    val manager = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
    manager.cancel(sessionId.hashCode())
    val deepLink = Uri.parse("personalai://voice-call/$sessionId?callAction=$action")
    val launch = Intent(Intent.ACTION_VIEW, deepLink, this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    startActivity(launch)
    finish()
  }

  private fun startRinging() {
    try {
      val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ringtone = RingtoneManager.getRingtone(this, uri)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) ringtone?.isLooping = true
      ringtone?.play()
    } catch (_: Exception) {
      // Notification-channel sound and vibration remain available if ringtone playback is blocked.
    }
  }

  private fun stopRinging() {
    try { ringtone?.stop() } catch (_: Exception) {}
    ringtone = null
  }

  override fun onDestroy() {
    stopRinging()
    super.onDestroy()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    sessionId = intent.getStringExtra(EXTRA_SESSION_ID).orEmpty()
    callTitle = intent.getStringExtra(EXTRA_CALL_TITLE) ?: callTitle
  }
}
