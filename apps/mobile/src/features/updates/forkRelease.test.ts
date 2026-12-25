import { describe, expect, it } from "vite-plus/test";

import { newestForkRelease } from "./forkRelease";

const release = (...names: string[]) => ({
  tag_name: "ignored",
  assets: names.map((name) => ({ name, browser_download_url: `https://example.test/${name}` })),
});

describe("newestForkRelease", () => {
  it("skips a release whose APK is not attached yet", () => {
    const releases = [
      release("T3-Code-0.1.18-nightly.20261226.9129-arm64.dmg", "nightly.yml"),
      release(
        "T3-Code-0.1.18-nightly.20261225.9128-arm64.zip",
        "T3-Code-0.1.18-nightly.20261225.9128-arm64.apk",
      ),
      release("T3-Code-0.1.18-nightly.20261224.9127-arm64.apk"),
    ];

    expect(newestForkRelease(releases, 9126)).toEqual({
      build: 9128,
      url: "https://example.test/T3-Code-0.1.18-nightly.20261225.9128-arm64.apk",
    });
  });

  it("offers nothing when the newest build is installed", () => {
    const releases = [release("T3-Code-0.1.18-nightly.20261225.9128-arm64.apk")];

    expect(newestForkRelease(releases, 9128)).toBeNull();
    expect(newestForkRelease(releases, 9130)).toBeNull();
  });

  it("offers nothing for a response that is not a release list", () => {
    expect(newestForkRelease({ message: "API rate limit exceeded" }, 1)).toBeNull();
  });
});
