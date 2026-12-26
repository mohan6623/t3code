package com.t3tools.nitrotrial

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ForkReleasesTest {
  private fun release(vararg names: String) = names.joinToString(",", """{"assets":[""", "]}") {
    """{"name":"$it","browser_download_url":"https://example.test/$it"}"""
  }

  @Test
  fun skipsAReleaseWhoseApkIsNotAttachedYet() {
    val feed = listOf(
      release("T3-Code-0.1.18-nightly.20261226.9139-arm64.dmg", "nightly.yml"),
      release(
        "T3-Code-0.1.18-nightly.20261226.9138-arm64.zip",
        "T3-Nitro-Android-0.1.18-nightly.20261226.9138-arm64.apk"
      ),
      release("T3-Nitro-Android-0.1.18-nightly.20261225.9137-arm64.apk")
    ).toString()

    assertEquals(
      ForkRelease(9138, "https://example.test/T3-Nitro-Android-0.1.18-nightly.20261226.9138-arm64.apk"),
      ForkReleases.newest(feed, 9136)
    )
  }

  @Test
  fun ignoresTheOlderAppsApk() {
    val feed = "[${release("T3-Code-0.1.18-nightly.20261226.9135-arm64.apk")}]"

    assertNull(ForkReleases.newest(feed, 9130))
  }

  @Test
  fun offersNothingWhenTheNewestBuildIsInstalled() {
    val feed = "[${release("T3-Nitro-Android-0.1.18-nightly.20261226.9138-arm64.apk")}]"

    assertNull(ForkReleases.newest(feed, 9138))
    assertNull(ForkReleases.newest(feed, 9140))
  }
}
