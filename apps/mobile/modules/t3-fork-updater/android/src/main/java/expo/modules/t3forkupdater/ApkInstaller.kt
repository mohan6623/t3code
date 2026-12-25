package expo.modules.t3forkupdater

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import java.io.File

internal object ApkInstaller {
  /**
   * Android 12 and later let an app replace itself without asking. Android can still ask, and older
   * versions always do; `onConfirmationNeeded` then receives the system dialog to show.
   */
  fun install(
    context: Context,
    apk: File,
    onConfirmationNeeded: (Intent) -> Unit,
    onDone: (error: String?) -> Unit
  ) {
    val installer = context.packageManager.packageInstaller
    installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }

    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(context.packageName)
    params.setSize(apk.length())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val sessionId = installer.createSession(params)
    installer.openSession(sessionId).use { session ->
      session.openWrite("update", 0, apk.length()).use { output ->
        apk.inputStream().use { it.copyTo(output) }
        session.fsync(output)
      }
      session.commit(statusSender(context, sessionId, onConfirmationNeeded, onDone))
    }
  }

  private fun statusSender(
    context: Context,
    sessionId: Int,
    onConfirmationNeeded: (Intent) -> Unit,
    onDone: (error: String?) -> Unit
  ) = "${context.packageName}.FORK_UPDATE_STATUS.$sessionId".let { action ->
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receiverContext: Context, intent: Intent) {
        val status = intent.getIntExtra(
          PackageInstaller.EXTRA_STATUS,
          PackageInstaller.STATUS_FAILURE
        )
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
          IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
            ?.let(onConfirmationNeeded)
          return
        }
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
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    PendingIntent.getBroadcast(
      context,
      sessionId,
      Intent(action).setPackage(context.packageName),
      PendingIntent.FLAG_UPDATE_CURRENT or mutable
    ).intentSender
  }
}
