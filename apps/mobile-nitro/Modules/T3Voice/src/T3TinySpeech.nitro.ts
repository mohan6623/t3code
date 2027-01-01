import { Android, type HybridObject } from "nitro-core";

export * from "#nitro/T3TinySpeech";

/** Fork: TinyASR, Telegram's small on-device speech recognizer. English. Android only. */
@Android({ language: "kotlin", implementation: { className: "HybridT3TinySpeech" } })
export declare class T3TinySpeech extends HybridObject {
  public constructor();

  isInstalled(): boolean;
  /** Downloads and checks the model; rejects when it fails or is cancelled. */
  install(): Promise<void>;
  /** 0 to 1 while `install` runs. */
  installProgress(): number;
  cancelInstall(): void;
  remove(): Promise<void>;

  /** Loads the model ahead of `transcribe`, which otherwise loads it itself. */
  prepare(): Promise<void>;
  /** Transcribes a finished `T3Voice` recording. `phrases` are words to favour. */
  transcribe(path: string, phrases: string[]): Promise<string>;
}
