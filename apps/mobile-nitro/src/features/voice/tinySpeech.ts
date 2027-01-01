import { translatableMessage } from "@t3tools/client-runtime/errors";
import {
  throwIfVoiceTranscriptionAborted,
  VoiceTranscriptionError,
  type VoiceTranscriber,
} from "@t3tools/client-runtime/voice-input";
import { T3TinySpeech } from "app-t3voice";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { Platform } from "nitro-ui-core";

import { preferencesAtom, savePreferences } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentProjects } from "../../state/threads.ts";
import { speechPhrases } from "./speechPhrases.ts";

const PROGRESS_INTERVAL_MS = 300;

/** What the model weighs to download: the two files in TinyAsrModel.kt. */
export const TINY_SPEECH_DOWNLOAD_BYTES = 35_337_796;

export type TinySpeechModelState =
  | { readonly phase: "missing"; readonly failed: boolean }
  | { readonly phase: "downloading"; readonly progress: number }
  | { readonly phase: "installed" };

const MISSING: TinySpeechModelState = { phase: "missing", failed: false };

let native: T3TinySpeech | undefined;
const tinySpeech = (): T3TinySpeech => (native ??= new T3TinySpeech());

function readModelState(): TinySpeechModelState {
  if (Platform.OS !== "android") return MISSING;
  try {
    return tinySpeech().isInstalled() ? { phase: "installed" } : MISSING;
  } catch {
    return MISSING;
  }
}

/** Fork: TinyASR's model on this device. Android only; elsewhere it stays missing. */
export const tinySpeechModelAtom = Atom.writable(
  readModelState,
  (ctx, next: TinySpeechModelState) => ctx.setSelf(next),
).pipe(Atom.keepAlive, Atom.withLabel("nitro:tiny-speech-model"));

/** Whether dictation on this device goes to TinyASR. */
export const tinySpeechActiveAtom = Atom.make(
  (get) => get(preferencesAtom).tinySpeechEnabled && get(tinySpeechModelAtom).phase === "installed",
).pipe(Atom.withLabel("nitro:tiny-speech-active"));

let cancelRequested = false;

/** Downloads the model, then uses it. */
export async function installTinySpeech(): Promise<void> {
  if (appAtomRegistry.get(tinySpeechModelAtom).phase !== "missing") return;
  cancelRequested = false;
  appAtomRegistry.set(tinySpeechModelAtom, { phase: "downloading", progress: 0 });
  const timer = setInterval(() => {
    appAtomRegistry.set(tinySpeechModelAtom, {
      phase: "downloading",
      progress: tinySpeech().installProgress(),
    });
  }, PROGRESS_INTERVAL_MS);
  try {
    await tinySpeech().install();
  } catch {
    appAtomRegistry.set(tinySpeechModelAtom, { phase: "missing", failed: !cancelRequested });
    return;
  } finally {
    clearInterval(timer);
  }
  appAtomRegistry.set(tinySpeechModelAtom, { phase: "installed" });
  await savePreferences({ tinySpeechEnabled: true });
}

export function cancelTinySpeechInstall(): void {
  cancelRequested = true;
  tinySpeech().cancelInstall();
}

export async function removeTinySpeech(): Promise<void> {
  await savePreferences({ tinySpeechEnabled: false });
  await tinySpeech().remove();
  appAtomRegistry.set(tinySpeechModelAtom, MISSING);
}

export const tinySpeechTranscriber: VoiceTranscriber = {
  prepare: async ({ signal }) => {
    throwIfVoiceTranscriptionAborted(signal);
    // Loads while recording; a failure shows when the transcript is asked for.
    void tinySpeech()
      .prepare()
      .catch(() => {});
    return {
      locale: "en",
      transcribe: async (path, { signal: transcribeSignal }) => {
        try {
          const titles = appAtomRegistry
            .get(environmentProjects.projectsAtom)
            .map((project) => project.title);
          const text = await tinySpeech().transcribe(path, speechPhrases(titles));
          throwIfVoiceTranscriptionAborted(transcribeSignal);
          return text;
        } catch (cause) {
          throwIfVoiceTranscriptionAborted(transcribeSignal);
          // Files that cannot load are deleted, so the next dictation uses the system's recognizer.
          appAtomRegistry.set(tinySpeechModelAtom, readModelState());
          throw new VoiceTranscriptionError({
            code: "transcription-failed",
            ...translatableMessage(msg("Voice transcription failed.")),
            cause,
          });
        }
      },
    };
  },
};
