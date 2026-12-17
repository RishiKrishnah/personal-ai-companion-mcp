package com.personalai.companion

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class IncomingCallActivity : Activity() {
  companion object {
    const val EXTRA_SESSION_ID = "companion_session_id"
    const val EXTRA_TITLE = "companion_call_title"
    const val EXTRA_BODY = "companion_call_body"
  }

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
    window.statusBarColor = Color.rgb(16, 24, 39)
    window.navigationBarColor = Color.rgb(16, 24, 39)
    window.decorView.setBackgroundColor(Color.rgb(16, 24, 39))

    val sessionId = intent.getStringExtra(EXTRA_SESSION_ID) ?: run { finish(); return }
    val title = intent.getStringExtra(EXTRA_TITLE) ?: "Personal AI Companion"
    val body = intent.getStringExtra(EXTRA_BODY) ?: "Incoming voice call"

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setPadding(32, 48, 32, 48)
      setBackgroundColor(Color.rgb(16, 24, 39))
    }
    root.addView(TextView(this).apply {
      text = "PERSONAL AI COMPANION"
      textSize = 13f
      letterSpacing = 0.16f
      setTextColor(Color.rgb(157, 183, 255))
      gravity = Gravity.CENTER
    })
    root.addView(TextView(this).apply {
      text = "AI"
      textSize = 38f
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      setTextColor(Color.WHITE)
      setBackgroundColor(Color.rgb(38, 60, 104))
      val size = (112 * resources.displayMetrics.density).toInt()
      layoutParams = LinearLayout.LayoutParams(size, size).apply {
        gravity = Gravity.CENTER
        topMargin = (42 * resources.displayMetrics.density).toInt()
        bottomMargin = (28 * resources.displayMetrics.density).toInt()
      }
    })
    root.addView(TextView(this).apply {
      text = title
      textSize = 23f
      typeface = Typeface.DEFAULT_BOLD
      gravity = Gravity.CENTER
      setTextColor(Color.WHITE)
    })
    root.addView(TextView(this).apply {
      text = body
      textSize = 15f
      gravity = Gravity.CENTER
      setTextColor(Color.LTGRAY)
      setPadding(0, 12, 0, 48)
    })

    val buttons = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
    }
    buttons.addView(actionButton("Decline", Color.rgb(217, 75, 85)) {
      IncomingCallActionReceiver.openApp(this, sessionId, "declined")
      finish()
    })
    buttons.addView(actionButton("Answer", Color.rgb(34, 160, 100)) {
      IncomingCallActionReceiver.openApp(this, sessionId, "accepted")
      finish()
    }.apply {
      (layoutParams as LinearLayout.LayoutParams).leftMargin =
        (24 * resources.displayMetrics.density).toInt()
    })
    root.addView(buttons)
    setContentView(root)
  }

  private fun actionButton(label: String, color: Int, onClick: () -> Unit): Button {
    return Button(this).apply {
      text = label
      textSize = 16f
      setTextColor(Color.WHITE)
      setBackgroundColor(color)
      setOnClickListener { onClick() }
      layoutParams = LinearLayout.LayoutParams(0, (56 * resources.displayMetrics.density).toInt(), 1f)
    }
  }
}
