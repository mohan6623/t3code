package expo.modules.t3forkupdater

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import androidx.core.content.ContextCompat
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/** The system download service keeps a transfer going when the app is closed or the network drops. */
internal class ApkDownloads(private val context: Context) {
  private class Entry(val id: Long, val url: String, val status: Int, val reason: Int)

  private val manager = context.getSystemService(DownloadManager::class.java)

  fun file(build: Int) = File(context.getExternalFilesDir(DIRECTORY), "$build.apk")

  fun clear() {
    entries().forEach { manager.remove(it.id) }
    context.getExternalFilesDir(DIRECTORY)?.listFiles()?.forEach { it.delete() }
  }

  /** Joins a transfer already under way for the same release, and drops those for older ones. */
  fun download(url: String, build: Int, allowMetered: Boolean, onDone: (error: String?) -> Unit) {
    val current = entries().lastOrNull { it.url == url && it.status != DownloadManager.STATUS_FAILED }
    if (current?.status == DownloadManager.STATUS_SUCCESSFUL && file(build).exists()) {
      onDone(null)
      return
    }
    val waitsForWifi = current?.status == DownloadManager.STATUS_PAUSED &&
      current.reason == DownloadManager.PAUSED_QUEUED_FOR_WIFI
    val joinable = current != null &&
      current.status != DownloadManager.STATUS_SUCCESSFUL &&
      !(allowMetered && waitsForWifi)

    val id = if (joinable) {
      current.id
    } else {
      clear()
      manager.enqueue(
        DownloadManager.Request(Uri.parse(url))
          .setTitle(context.applicationInfo.loadLabel(context.packageManager))
          .setMimeType("application/vnd.android.package-archive")
          .setAllowedOverMetered(allowMetered)
          .setDestinationInExternalFilesDir(context, DIRECTORY, file(build).name)
      )
    }
    awaitEnd(id, onDone)
  }

  private fun awaitEnd(id: Long, onDone: (error: String?) -> Unit) {
    val finished = AtomicBoolean(false)
    lateinit var receiver: BroadcastReceiver
    fun finishIfEnded() {
      val entry = entries().firstOrNull { it.id == id }
      val error = when (entry?.status) {
        null -> "The download was cancelled."
        DownloadManager.STATUS_SUCCESSFUL -> null
        DownloadManager.STATUS_FAILED -> "The download failed (${entry.reason})."
        else -> return
      }
      if (!finished.compareAndSet(false, true)) return
      context.unregisterReceiver(receiver)
      onDone(error)
    }
    receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) == id) finishIfEnded()
      }
    }
    // Exported because the download service runs under its own uid.
    ContextCompat.registerReceiver(
      context,
      receiver,
      IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
      ContextCompat.RECEIVER_EXPORTED
    )
    // The transfer may have ended before the receiver was in place.
    finishIfEnded()
  }

  private fun entries(): List<Entry> = manager.query(DownloadManager.Query()).use { cursor ->
    val id = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
    val url = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_URI)
    val status = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
    val reason = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)
    buildList {
      while (cursor.moveToNext()) {
        add(Entry(cursor.getLong(id), cursor.getString(url), cursor.getInt(status), cursor.getInt(reason)))
      }
    }
  }

  private companion object {
    const val DIRECTORY = "fork-updates"
  }
}
