package expo.modules.t3forkupdater

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Updates the app on Wi-Fi while it is closed. While it is in use, forkUpdate.ts does the work. */
class BackgroundUpdateWorker(context: Context, parameters: WorkerParameters) :
  Worker(context, parameters) {
  override fun doWork(): Result {
    val feedUrl = inputData.getString(FEED_URL) ?: return Result.failure()
    // Android 11 and older ask before every install, which needs the app on screen.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return Result.success()
    if (isInUse() || !applicationContext.packageManager.canRequestPackageInstalls()) {
      return Result.success()
    }

    val release = try {
      ForkReleases.fetchNewest(applicationContext, feedUrl)
    } catch (_: Exception) {
      return Result.retry()
    } ?: return Result.success()

    val downloads = ApkDownloads(applicationContext)
    // A download that outlives this run continues in the system service, and the retry joins it.
    val downloaded = await { done ->
      downloads.download(release.url, release.build, allowMetered = false) { done(it == null) }
    }
    if (!downloaded) return Result.retry()
    if (isInUse()) return Result.success()

    // A successful install stops this process, so only a refusal gets past here.
    await { done ->
      ApkInstaller.install(
        applicationContext,
        downloads.file(release.build),
        onConfirmationNeeded = { done(false) }
      ) { done(it == null) }
    }
    return Result.success()
  }

  private fun await(start: (done: (Boolean) -> Unit) -> Unit): Boolean {
    val latch = CountDownLatch(1)
    var succeeded = false
    start {
      succeeded = it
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

  companion object {
    private const val NAME = "fork-update"
    private const val FEED_URL = "feedUrl"
    private const val INTERVAL_HOURS = 6L

    // WorkManager stops a run after ten minutes.
    private const val WAIT_MINUTES = 8L

    fun schedule(context: Context, feedUrl: String) {
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(
        NAME,
        ExistingPeriodicWorkPolicy.UPDATE,
        PeriodicWorkRequestBuilder<BackgroundUpdateWorker>(INTERVAL_HOURS, TimeUnit.HOURS)
          .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build())
          .setInputData(workDataOf(FEED_URL to feedUrl))
          .build()
      )
    }
  }
}
