package com.personalai.companion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

class IncomingCallActionReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_ANSWER = "com.personalai.companion.action.ANSWER_CALL"
    const val ACTION_DECLINE = "com.personalai.companion.action.DECLINE_CALL"

    fun openApp(context: Context, sessionId: String, response: String) {
      val uri = Uri.Builder()
        .scheme("personalai")
        .authority("incoming-call")
        .appendPath(sessionId)
        .appendQueryParameter("action", response)
        .build()
      val launch = Intent(Intent.ACTION_VIEW, uri, context, MainActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      }
      context.startActivity(launch)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    val sessionId = intent.getStringExtra(IncomingCallActivity.EXTRA_SESSION_ID) ?: return
    val response = when (intent.action) {
      ACTION_ANSWER -> "accepted"
      ACTION_DECLINE -> "declined"
      else -> return
    }
    openApp(context, sessionId, response)
  }
}
