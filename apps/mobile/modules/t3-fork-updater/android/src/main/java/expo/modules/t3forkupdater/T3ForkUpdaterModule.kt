package expo.modules.t3forkupdater

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Fork: downloads this fork's APK releases and installs them over the running app. */
class T3ForkUpdaterModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: error("The app is not active.")

  private var isForeground = true
  private var pendingConfirmation: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("T3ForkUpdater")

    Function("canInstall") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
        context.packageManager.canRequestPackageInstalls()
    }

    Function("isMetered") {
      context.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered
    }

    Function("openInstallPermission") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startActivity(
          Intent(
            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:${context.packageName}")
          ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
    }

    Function("clearDownloads") { ApkDownloads(context).clear() }

    Function("scheduleBackgroundUpdates") { feedUrl: String ->
      BackgroundUpdateWorker.schedule(context, feedUrl)
    }

    AsyncFunction("findRelease") { feedUrl: String ->
      ForkReleases.fetchNewest(context, feedUrl)?.let { mapOf("build" to it.build, "url" to it.url) }
    }

    AsyncFunction("download") { url: String, build: Int, allowMetered: Boolean, promise: Promise ->
      ApkDownloads(context).download(url, build, allowMetered) { error ->
        if (error == null) promise.resolve(null)
        else promise.reject("ERR_FORK_UPDATE_DOWNLOAD", error, null)
      }
    }

    // Resolves only if Android reports success before it stops this process, which it usually does not.
    AsyncFunction("install") { build: Int, promise: Promise ->
      ApkInstaller.install(
        context,
        ApkDownloads(context).file(build),
        onConfirmationNeeded = ::confirm
      ) { error ->
        if (error == null) promise.resolve(null)
        else promise.reject("ERR_FORK_UPDATE_INSTALL", error, null)
      }
    }

    OnActivityEntersForeground {
      isForeground = true
      pendingConfirmation?.let(::confirm)
    }

    OnActivityEntersBackground { isForeground = false }
  }

  // Android blocks activity starts from the background, so the dialog waits for the next visit.
  private fun confirm(confirmation: Intent) {
    val activity = appContext.currentActivity
    if (!isForeground || activity == null) {
      pendingConfirmation = confirmation
      return
    }
    pendingConfirmation = null
    activity.startActivity(confirmation)
  }
}
