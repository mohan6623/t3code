import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** A fork build published on GitHub. `build` is its Android version code. */
export interface ForkRelease {
  readonly build: number;
  readonly url: string;
}

const decodeReleases = Schema.decodeUnknownOption(
  Schema.Array(
    Schema.Struct({
      assets: Schema.Array(
        Schema.Struct({ name: Schema.String, browser_download_url: Schema.String }),
      ),
    }),
  ),
);

// Named by the "Sign APK" step in .github/workflows/fork-desktop.yml.
const APK_NAME = /^T3-Code-.+\.(\d+)-arm64\.apk$/;

/**
 * The newest fork build above `installedBuild` in a GitHub releases response, or null. The APK
 * joins its release after the desktop apps, so the newest release may not have one yet.
 */
export function newestForkRelease(releases: unknown, installedBuild: number): ForkRelease | null {
  let newest: ForkRelease | null = null;
  for (const release of Option.getOrElse(decodeReleases(releases), () => [])) {
    for (const asset of release.assets) {
      const build = Number(APK_NAME.exec(asset.name)?.[1] ?? Number.NaN);
      if (build > (newest?.build ?? installedBuild)) {
        newest = { build, url: asset.browser_download_url };
      }
    }
  }
  return newest;
}
