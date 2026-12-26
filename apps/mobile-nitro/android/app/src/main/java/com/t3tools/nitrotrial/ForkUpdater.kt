package com.t3tools.nitrotrial

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.annotation.RequiresApi
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Fork: updates the app from this fork's GitHub releases, on Wi-Fi, while it is closed. */
internal object ForkUpdater {
  private const val WORK_NAME = "fork-update"
  private const val INTERVAL_HOURS = 6L
  private const val RETRY_MINUTES = 15L
  private const val SETTLE_MS = 2_000L

  private var askedThisLaunch = false

  fun start(activity: Activity) {
    // Android 11 and older confirm every install on screen, so nothing could happen while closed.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || feedUrl(activity).isEmpty()) return
    schedule(activity.applicationContext)
    // Welcome and sign-in open in their own window, which would cover the question. So it waits
    // until the app's main window has stayed in front for a moment.
    val view = activity.window.decorView
    val ask = Runnable { if (view.hasWindowFocus()) requestPermission(activity) }
    view.viewTreeObserver.addOnWindowFocusChangeListener { focused ->
      view.removeCallbacks(ask)
      if (focused) view.postDelayed(ask, SETTLE_MS)
    }
  }

  private fun requestPermission(activity: Activity) {
    if (askedThisLaunch || activity.packageManager.canRequestPackageInstalls()) return
    askedThisLaunch = true
    AlertDialog.Builder(activity)
      .setTitle(R.string.fork_update_permission_title)
      .setMessage(R.string.fork_update_permission_message)
      .setNegativeButton(R.string.fork_update_permission_later, null)
      .setPositiveButton(R.string.fork_update_permission_open) { _, _ ->
        activity.startActivity(
          Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${activity.packageName}")
          )
        )
      }
      .show()
  }

  fun feedUrl(context: Context) = context.getString(R.string.fork_update_feed_url)

  private fun schedule(context: Context) {
    val request = PeriodicWorkRequest.Builder(
      ForkUpdateWorker::class.java,
      INTERVAL_HOURS,
      TimeUnit.HOURS
    )
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
      .setBackoffCriteria(BackoffPolicy.LINEAR, RETRY_MINUTES, TimeUnit.MINUTES)
      .build()
    WorkManager.getInstance(context)
      .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
  }
}

/** Public because WorkManager creates it by class name. */
@RequiresApi(Build.VERSION_CODES.S)
class ForkUpdateWorker(context: Context, parameters: WorkerParameters) :
  Worker(context, parameters) {
  override fun doWork(): Result {
    val feedUrl = ForkUpdater.feedUrl(applicationContext)
    if (feedUrl.isEmpty() || !applicationContext.packageManager.canRequestPackageInstalls()) {
      return Result.success()
    }
    if (isInUse()) return Result.retry()

    val downloads = ForkApkDownloads(applicationContext)
    val release = try {
      ForkReleases.fetchNewest(applicationContext, feedUrl)
    } catch (_: Exception) {
      return Result.retry()
    }
    if (release == null) {
      downloads.clear()
      return Result.success()
    }

    // A download that outlives this run continues in the system service, and the retry joins it.
    if (!await { done -> downloads.download(release.url, release.build, done) }) return Result.retry()
    if (isInUse()) return Result.retry()

    // A successful install stops this process, so only a refusal gets past here.
    await { done ->
      ForkApkInstaller.install(applicationContext, downloads.file(release.build), done)
    }
    return Result.success()
  }

  private fun await(start: (done: (error: String?) -> Unit) -> Unit): Boolean {
    val latch = CountDownLatch(1)
    var succeeded = false
    start { error ->
      succeeded = error == null
      latch.countDown()
    }
    return latch.await(WAIT_MINUTES, TimeUnit.MINUTES) && succeeded
  }

  /** On screen, or running a foreground service such as audio playback. */
  private fun isInUse(): Boolean {
    val state = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(state)
    return state.importance <=
      ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE
  }

  private companion object {
    // WorkManager stops a run after ten minutes.
    const val WAIT_MINUTES = 8L
  }
}
