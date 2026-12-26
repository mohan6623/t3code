package com.t3tools.nitrotrial

import android.content.Context
import androidx.core.content.pm.PackageInfoCompat
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONArray

/** A fork build published on GitHub. `build` is its Android version code. */
internal data class ForkRelease(val build: Int, val url: String)

internal object ForkReleases {
  // Named by the "Sign APK" step in .github/workflows/fork-desktop.yml.
  private val APK_NAME = Regex("""T3-Nitro-Android-.+\.(\d+)-arm64\.apk""")
  private const val TIMEOUT_MS = 20_000

  /** The newest release above the installed build, or null. Blocks on the network. */
  fun fetchNewest(context: Context, feedUrl: String): ForkRelease? {
    val connection = URL(feedUrl).openConnection() as HttpURLConnection
    connection.connectTimeout = TIMEOUT_MS
    connection.readTimeout = TIMEOUT_MS
    connection.setRequestProperty("Accept", "application/vnd.github+json")
    val feed = try {
      check(connection.responseCode == HttpURLConnection.HTTP_OK) {
        "GitHub releases answered with ${connection.responseCode}."
      }
      connection.inputStream.bufferedReader().use { it.readText() }
    } finally {
      connection.disconnect()
    }
    val installed = context.packageManager.getPackageInfo(context.packageName, 0)
    return newest(feed, PackageInfoCompat.getLongVersionCode(installed))
  }

  /** The APK joins its release after the desktop apps, so the newest release may not have one yet. */
  fun newest(feed: String, installedBuild: Long): ForkRelease? {
    val releases = JSONArray(feed)
    return (0 until releases.length())
      .map { releases.getJSONObject(it).getJSONArray("assets") }
      .flatMap { assets -> (0 until assets.length()).map(assets::getJSONObject) }
      .mapNotNull { asset ->
        val build = APK_NAME.matchEntire(asset.getString("name"))?.groupValues?.get(1)?.toIntOrNull()
        build?.let { ForkRelease(it, asset.getString("browser_download_url")) }
      }
      .filter { it.build > installedBuild }
      .maxByOrNull { it.build }
  }
}
