import {
  clampFileAttachmentUploadBytes,
  fileAttachmentTooLargeMessage,
} from "@t3tools/client-runtime/state/attachments";
import { VoiceTranscriptionError } from "@t3tools/client-runtime/voice-input";
import { PROVIDER_SEND_TURN_MAX_ATTACHMENTS } from "@t3tools/contracts/chatAttachment";
import {
  encodeSpeechWav,
  m4aRecordingName,
  type SelectableAudioModel,
} from "@t3tools/shared/speech";
import { File, Paths } from "expo-file-system";
import { translatableMessage } from "@t3tools/client-runtime/errors";
import { getMessages, msg } from "gt-react-native";

import {
  isComposerFileValidationError,
  createComposerFileAttachment,
  createGeneratedComposerAttachment,
  removePersistedComposerAttachmentFile,
} from "../../lib/composerImages";
import { startComposerDraftOperation } from "../../state/composerDraftOperations";
import { appendComposerDraftAttachments } from "../../state/use-composer-drafts";
import { decodeRecording } from "./voiceDestination";

export async function attachVoiceRecording(input: {
  readonly draftKey: string;
  readonly uri: string;
  readonly driver: string | undefined;
  readonly selectableModels: readonly SelectableAudioModel[];
  readonly capabilities: object | undefined;
  readonly durationMillis: number | undefined;
  readonly signal: AbortSignal;
  readonly maxBytes: number;
  readonly readExistingCount: () => number | null;
}) {
  const operation = startComposerDraftOperation(input.draftKey);
  const cancelled = () => input.signal.aborted || operation.signal.aborted;
  try {
    const maxBytes = clampFileAttachmentUploadBytes(input.maxBytes);
    const name = m4aRecordingName(
      input.uri,
      input.driver,
      input.durationMillis,
      Date.now(),
      input.capabilities,
      input.selectableModels,
    );
    const attachment = name
      ? await createComposerFileAttachment({
          uri: input.uri,
          name,
          mimeType: "audio/mp4",
          sizeBytes: null,
          maxBytes,
        })
      : await createWavAttachment(input.uri, maxBytes, cancelled);
    if (!attachment) return "cancelled" as const;
    const existingCount = input.readExistingCount();
    if (cancelled() || existingCount === null) {
      await removePersistedComposerAttachmentFile(attachment.fileUri);
      return "cancelled" as const;
    }
    const rejected = appendComposerDraftAttachments(input.draftKey, [attachment], {
      maxAttachments: PROVIDER_SEND_TURN_MAX_ATTACHMENTS - existingCount,
      addition: operation.addition,
    });
    if (rejected) {
      throw new VoiceTranscriptionError({
        code: "transcription-failed",
        ...translatableMessage(
          msg`You can attach up to ${{ max: PROVIDER_SEND_TURN_MAX_ATTACHMENTS }} attachments per message.`,
        ),
      });
    }
  } catch (error) {
    if (isComposerFileValidationError(error)) {
      throw new VoiceTranscriptionError({ code: "transcription-failed", message: error.message });
    }
    throw error;
  } finally {
    operation.finish();
  }
}

async function createWavAttachment(uri: string, maxBytes: number, cancelled: () => boolean) {
  const pcm = await decodeRecording(uri);
  if (cancelled()) return null;
  if (!pcm.length || pcm.length % 2) {
    throw new VoiceTranscriptionError({
      code: "transcription-failed",
      ...translatableMessage(msg("This recording couldn’t be read. Try recording again.")),
    });
  }
  const contents = encodeSpeechWav({ s16le: pcm });
  const name = `recording-${Date.now()}.wav`;
  if (contents.byteLength > maxBytes) {
    const m = await getMessages();
    throw new VoiceTranscriptionError({
      code: "unavailable",
      message: fileAttachmentTooLargeMessage(m(msg("Audio")), maxBytes, m),
    });
  }
  return createGeneratedComposerAttachment({
    contents,
    name,
    mimeType: "audio/wav",
    maxBytes,
  });
}

/** Fork: one file holding the draft's voice recordings in order, so they can be dictated after all. */
export async function joinVoiceRecordings(uris: ReadonlyArray<string>) {
  const [first] = uris;
  if (uris.length === 1 && first !== undefined) return { uri: first, release: () => {} };
  const parts: Uint8Array[] = [];
  for (const uri of uris) parts.push(await decodeRecording(uri));
  if (parts.some((part) => !part.length || part.length % 2)) return null;
  const samples = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    samples.set(part, offset);
    offset += part.length;
  }
  const joined = new File(Paths.cache, `voice-recordings-${Date.now()}.wav`);
  joined.write(encodeSpeechWav({ s16le: samples }));
  return {
    uri: joined.uri,
    release: () => {
      if (joined.exists) joined.delete();
    },
  };
}
