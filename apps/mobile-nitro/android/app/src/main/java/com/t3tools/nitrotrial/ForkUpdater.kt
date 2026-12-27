package com.t3tools.nitrotrial

import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.widget.Toast
import androidx.annotation.RequiresApi
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread

/**
 * Fork: updates the app from this fork's GitHub releases. Opening the app looks for an update and
 * downloads it on Wi-Fi. It is then offered on screen, and installs by itself once the app is left.
 * An hourly job does the same while the app stays closed.
 */
internal object ForkUpdater {
  private const val WORK_NAME = "fork-update"
  private const val CHECK_NAME = "fork-update-check"
  private const val LEAVE_NAME = "fork-update-leave"
  private const val INTERVAL_HOURS = 1L
  // GitHub answers 60 requests an hour for one address.
  private const val CHECK_PAUSE_MS = 10 * 60_000L
  // Long enough to copy something from another app and come back.
  private const val LEAVE_SECONDS = 60L
  private const val RETRY_MINUTES = 15L
  private const val SETTLE_MS = 2_000L

  private val main = Handler(Looper.getMainLooper())
  private var askedThisLaunch = false
  private var watching = false
  private var startedActivities = 0
  private var front: Activity? = null
  private var offeredBuild = 0

  /** Downloaded, and waiting for the app to be left. */
  @Volatile
  var ready: ForkRelease? = null
    private set

  @Volatile
  var checkedAt = 0L

  fun start(activity: Activity) {
    // Android 11 and older confirm every install on screen, so nothing could happen while closed.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || feedUrl(activity).isEmpty()) return
    schedule(activity.applicationContext)
    watch(activity.application)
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

  @RequiresApi(Build.VERSION_CODES.S)
  private fun watch(application: Application) {
    if (watching) return
    watching = true
    application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        startedActivities += 1
        if (startedActivities == 1) opened(application)
      }

      override fun onActivityResumed(activity: Activity) {
        front = activity
        offer()
      }

      override fun onActivityPaused(activity: Activity) {
        if (front === activity) front = null
      }

      override fun onActivityStopped(activity: Activity) {
        startedActivities -= 1
        if (startedActivities == 0 && !activity.isChangingConfigurations) left(application)
      }

      override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit
      override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
      override fun onActivityDestroyed(activity: Activity) = Unit
    })
  }

  private fun opened(context: Context) {
    val work = WorkManager.getInstance(context)
    work.cancelUniqueWork(LEAVE_NAME)
    if (checkedAt != 0L && SystemClock.elapsedRealtime() - checkedAt < CHECK_PAUSE_MS) return
    val request = OneTimeWorkRequest.Builder(ForkUpdateWorker::class.java)
      .setConstraints(onWifi())
      .setBackoffCriteria(BackoffPolicy.LINEAR, RETRY_MINUTES, TimeUnit.MINUTES)
      .build()
    work.enqueueUniqueWork(CHECK_NAME, ExistingWorkPolicy.KEEP, request)
  }

  private fun left(context: Context) {
    if (ready == null) return
    val request = OneTimeWorkRequest.Builder(ForkUpdateWorker::class.java)
      .setInitialDelay(LEAVE_SECONDS, TimeUnit.SECONDS)
      .build()
    WorkManager.getInstance(context)
      .enqueueUniqueWork(LEAVE_NAME, ExistingWorkPolicy.REPLACE, request)
  }

  /** The update is on the phone while the app is open. */
  @RequiresApi(Build.VERSION_CODES.S)
  fun downloaded(release: ForkRelease) {
    ready = release
    main.post(::offer)
  }

  /** Android would not install it unseen, so opening the app offers it again. */
  fun refused() {
    ready = null
    checkedAt = 0L
    main.post { offeredBuild = 0 }
  }

  @RequiresApi(Build.VERSION_CODES.S)
  private fun offer() {
    val activity = front ?: return
    val release = ready ?: return
    if (offeredBuild == release.build) return
    offeredBuild = release.build
    AlertDialog.Builder(activity)
      .setTitle(R.string.fork_update_ready_title)
      .setMessage(activity.getString(R.string.fork_update_ready_message, release.build))
      .setNegativeButton(R.string.fork_update_ready_later, null)
      .setPositiveButton(R.string.fork_update_ready_install) { _, _ -> installNow(activity, release) }
      .show()
  }

  /** A successful install closes the app, so only a refusal comes back. */
  @RequiresApi(Build.VERSION_CODES.S)
  private fun installNow(activity: Activity, release: ForkRelease) {
    val context = activity.applicationContext
    thread(name = "fork-update-install") {
      val failed = { error: String ->
        main.post { Toast.makeText(context, error, Toast.LENGTH_LONG).show() }
        Unit
      }
      runCatching {
        ForkApkInstaller.install(
          context,
          ForkApkDownloads(context).file(release.build),
          // Some phones insist on asking; the app is open, so the question can be shown.
          onConfirm = { question -> main.post { front?.startActivity(question) } }
        ) { error -> if (error != null) failed(error) }
      }.onFailure { failed(it.message ?: it.toString()) }
    }
  }

  private fun onWifi() =
    Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build()

  fun feedUrl(context: Context) = context.getString(R.string.fork_update_feed_url)

  private fun schedule(context: Context) {
    val request = PeriodicWorkRequest.Builder(
      ForkUpdateWorker::class.java,
      INTERVAL_HOURS,
      TimeUnit.HOURS
    )
      .setConstraints(onWifi())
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
    // The hourly run and the one that opening or leaving the app starts can meet.
    if (!running.tryLock()) return Result.retry()
    try {
      return update(feedUrl)
    } finally {
      running.unlock()
    }
  }

  private fun update(feedUrl: String): Result {
    val downloads = ForkApkDownloads(applicationContext)
    val release = ForkUpdater.ready?.takeIf { downloads.file(it.build).exists() } ?: try {
      ForkReleases.fetchNewest(applicationContext, feedUrl)
    } catch (_: Exception) {
      return Result.retry()
    }
    ForkUpdater.checkedAt = SystemClock.elapsedRealtime()
    if (release == null) {
      downloads.clear()
      return Result.success()
    }

    // A download that outlives this run continues in the system service, and the retry joins it.
    if (!await { done -> downloads.download(release.url, release.build, done) }) return Result.retry()
    if (isInUse()) {
      ForkUpdater.downloaded(release)
      return Result.success()
    }

    // A successful install stops this process, so only a refusal gets past here.
    val installed = await { done ->
      ForkApkInstaller.install(applicationContext, downloads.file(release.build), onDone = done)
    }
    if (!installed) ForkUpdater.refused()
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
    val running = ReentrantLock()

    // WorkManager stops a run after ten minutes.
    const val WAIT_MINUTES = 8L
  }
}
