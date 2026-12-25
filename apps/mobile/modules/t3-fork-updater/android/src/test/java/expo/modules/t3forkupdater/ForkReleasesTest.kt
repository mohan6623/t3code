package expo.modules.t3forkupdater

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], manifest = Config.NONE)
class ForkReleasesTest {
  private fun release(vararg names: String) = names.joinToString(",", """{"assets":[""", "]}") {
    """{"name":"$it","browser_download_url":"https://example.test/$it"}"""
  }

  @Test
  fun skipsAReleaseWhoseApkIsNotAttachedYet() {
    val feed = listOf(
      release("T3-Code-0.1.18-nightly.20261226.9129-arm64.dmg", "nightly.yml"),
      release(
        "T3-Code-0.1.18-nightly.20261225.9128-arm64.zip",
        "T3-Code-0.1.18-nightly.20261225.9128-arm64.apk"
      ),
      release("T3-Code-0.1.18-nightly.20261224.9127-arm64.apk")
    ).toString()

    assertEquals(
      ForkRelease(9128, "https://example.test/T3-Code-0.1.18-nightly.20261225.9128-arm64.apk"),
      ForkReleases.newest(feed, 9126)
    )
  }

  @Test
  fun offersNothingWhenTheNewestBuildIsInstalled() {
    val feed = "[${release("T3-Code-0.1.18-nightly.20261225.9128-arm64.apk")}]"

    assertNull(ForkReleases.newest(feed, 9128))
    assertNull(ForkReleases.newest(feed, 9130))
  }
}
