import { getMessages, msg } from "gt-react-native";
import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";

import * as Dialog from "../../components/ui/Dialog";
import { subscribeAppActive } from "../../lib/appState";
import { beginForegroundHandoff } from "../../lib/foreground-handoff";
import { whenLaunchSettled } from "../../lib/launchSettled";
import { type AppUpdateClient, runAppUpdateCheck } from "./app-updates";

// Fork: the Android app updates itself from this fork's GitHub releases. It stands in for Expo's
// over-the-air client, so the checks, prompts and install timing in app-updates.ts stay upstream's.

/** `build` is the Android version code. */
interface ForkRelease {
  readonly build: number;
  readonly url: string;
}

interface ForkUpdater {
  readonly canInstall: () => boolean;
  readonly isMetered: () => boolean;
  readonly openInstallPermission: () => void;
  readonly clearDownloads: () => void;
  /** Also updates while the app is closed; see BackgroundUpdateWorker.kt. */
  readonly scheduleBackgroundUpdates: (feedUrl: string) => void;
  /** The newest release above the installed build. */
  readonly findRelease: (feedUrl: string) => Promise<ForkRelease | null>;
  readonly download: (url: string, build: number, allowMetered: boolean) => Promise<void>;
  readonly install: (build: number) => Promise<void>;
}

const feedUrl = Constants.expoConfig?.extra?.forkUpdateFeedUrl as string | undefined;
const updater = feedUrl ? requireOptionalNativeModule<ForkUpdater>("T3ForkUpdater") : null;

async function findRelease(native: ForkUpdater, url: string): Promise<ForkRelease | null> {
  const newest = await native.findRelease(url);
  if (newest === null) native.clearDownloads();
  return newest;
}

async function requestInstallPermission(native: ForkUpdater): Promise<void> {
  if (native.canInstall()) return;
  const m = await getMessages();
  const accepted = await new Promise<boolean>((resolve) => {
    Dialog.alert(
      m(msg("Allow app updates")),
      m(
        msg(
          "To update itself, T3 Code needs permission to install apps. Turn it on in the next screen, then come back.",
        ),
      ),
      [
        { onPress: () => resolve(false), style: "cancel", text: m(msg("Later")) },
        { onPress: () => resolve(true), text: m(msg("Open settings")) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
  if (accepted) {
    const endHandoff = beginForegroundHandoff();
    await new Promise<void>((resolve) => {
      const unsubscribe = subscribeAppActive(() => {
        unsubscribe();
        resolve();
      });
      native.openInstallPermission();
    });
    endHandoff();
  }
  if (!native.canInstall()) throw new Error(m(msg("T3 Code is not allowed to install updates.")));
}

let launchPermission: Promise<void> | undefined;

/** Asks at most once per launch, however many automatic checks need it. */
function requestLaunchPermission(native: ForkUpdater): Promise<void> {
  return (launchPermission ??= requestInstallPermission(native));
}

// Shared, so either client can install what the other downloaded.
let release: ForkRelease | null = null;

function createClient(native: ForkUpdater, url: string, allowMetered: boolean): AppUpdateClient {
  return {
    isEnabled: true,
    checkForUpdateAsync: async () => {
      // An APK is over 100 MB, so mobile data waits for a tap on the "Update available" notice.
      if (!allowMetered && native.isMetered()) {
        return { isAvailable: false, isRollBackToEmbedded: false };
      }
      release = await findRelease(native, url);
      return { isAvailable: release !== null, isRollBackToEmbedded: false };
    },
    fetchUpdateAsync: async () => {
      if (release === null) return { isNew: false, isRollBackToEmbedded: false };
      await (allowMetered ? requestInstallPermission(native) : requestLaunchPermission(native));
      await native.download(release.url, release.build, allowMetered);
      return { isNew: true, isRollBackToEmbedded: false };
    },
    reloadAsync: async () => {
      if (release !== null) await native.install(release.build);
    },
  };
}

/** Undefined outside fork builds, which leaves Expo's client in charge. */
export const forkUpdateClient =
  updater && feedUrl ? createClient(updater, feedUrl, false) : undefined;

/** For checks the user asked for, which may use mobile data. */
export const requestedForkUpdateClient =
  updater && feedUrl ? createClient(updater, feedUrl, true) : undefined;

/** The build waiting for the user because the phone is on mobile data, or null. */
export async function readForkUpdateNotice(): Promise<string | null> {
  if (!updater || !feedUrl || !updater.isMetered()) return null;
  const newest = await findRelease(updater, feedUrl);
  return newest === null ? null : String(newest.build);
}

/** Downloads over any network; the update installs when the user next leaves the app. */
export async function startRequestedForkUpdate(): Promise<void> {
  if (!requestedForkUpdateClient) return;
  const m = await getMessages();
  await runAppUpdateCheck({
    client: requestedForkUpdateClient,
    onFailure: (message) => Dialog.alert(m(msg("Update failed")), message),
  });
}

/** Asks for the permission up front, so later updates need no visit to the app. */
export function startForkUpdates(): void {
  if (!updater || !feedUrl) return;
  updater.scheduleBackgroundUpdates(feedUrl);
  void whenLaunchSettled()
    .then(() => requestLaunchPermission(updater))
    .catch(() => undefined);
}
