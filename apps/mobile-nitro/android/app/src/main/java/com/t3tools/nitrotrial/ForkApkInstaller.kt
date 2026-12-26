package com.t3tools.nitrotrial

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat
import java.io.File

internal object ForkApkInstaller {
  /**
   * Android 12 and later let an app replace itself without asking. Android can still ask, for one
   * when the last update was under 30 seconds ago; that counts as a failure, and a later run retries.
   */
  @RequiresApi(Build.VERSION_CODES.S)
  fun install(context: Context, apk: File, onDone: (error: String?) -> Unit) {
    val installer = context.packageManager.packageInstaller
    installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }

    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(context.packageName)
    params.setSize(apk.length())
    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    val sessionId = installer.createSession(params)
    installer.openSession(sessionId).use { session ->
      session.openWrite("update", 0, apk.length()).use { output ->
        apk.inputStream().use { it.copyTo(output) }
        session.fsync(output)
      }
      session.commit(statusSender(context, sessionId, onDone))
    }
  }

  @RequiresApi(Build.VERSION_CODES.S)
  private fun statusSender(
    context: Context,
    sessionId: Int,
    onDone: (error: String?) -> Unit
  ) = "${context.packageName}.FORK_UPDATE_STATUS.$sessionId".let { action ->
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receiverContext: Context, intent: Intent) {
        val status = intent.getIntExtra(
          PackageInstaller.EXTRA_STATUS,
          PackageInstaller.STATUS_FAILURE
        )
        context.unregisterReceiver(this)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        onDone(
          if (status == PackageInstaller.STATUS_SUCCESS) null
          else message ?: "The installation failed ($status)."
        )
      }
    }
    ContextCompat.registerReceiver(
      context,
      receiver,
      IntentFilter(action),
      ContextCompat.RECEIVER_NOT_EXPORTED
    )
    // The installer adds the status extras, so the intent has to be mutable.
    PendingIntent.getBroadcast(
      context,
      sessionId,
      Intent(action).setPackage(context.packageName),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
    ).intentSender
  }
}
