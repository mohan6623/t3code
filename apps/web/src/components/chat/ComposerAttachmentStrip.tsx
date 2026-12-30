import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ChatAttachment,
  ChatFileAttachment,
  SnapShotSource,
} from "@t3tools/contracts/chatAttachment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { addedOrderIndex, formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import { voiceMessageDuration } from "@t3tools/shared/speech";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { T, useGT, useMessages, plural, part } from "gt-react";
import {
  CircleAlertIcon,
  FileIcon,
  FolderIcon,
  ImageIcon,
  KeyRoundIcon,
  PaperclipIcon,
  PlayIcon,
  XIcon,
} from "lucide-react";
import { type ComponentProps, type Ref, useLayoutEffect, useRef, useState } from "react";

import {
  type ComposerFileAttachment,
  type ComposerImageAttachment,
  type DraftId,
  composerFileNeedsReattach,
} from "../../composerDraftStore";
import { retryAttachmentUpload, useAttachmentUploadStore } from "../../lib/attachmentUploadQueue";
import { textDirection } from "../../textDirection";
import {
  attachmentUploadFailureText,
  type AttachmentUploadState,
} from "../../lib/attachmentUploadState";
import { useAttachmentUploadProgress } from "../../hooks/useAttachmentUploadProgress";
import { isHeicImageFile } from "../../lib/imageCompression";
import {
  type PendingSnapShotAnimation,
  scheduleSnapShotAnimationDestination,
  setSnapShotAnimationDestination,
  shouldAnimateSnapShotArrival,
} from "../../lib/snapShotAnimation";
import { cn } from "~/lib/utils";
import { getComposerAttachmentPreviewCounts } from "../composerFooterLayout";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { AttachmentFilePreview } from "../files/AttachmentFilePreview";
import { passFindToCode } from "../files/FilePreviewDialog";
import { InlineAudioPreview } from "../files/InlineAudioPreview";
import { AttachmentImage } from "../media/AttachmentImage";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ComposerImageThumbnail } from "./ComposerImageThumbnail";
import { isQueuedFileAttachment } from "./queuedMessageEdit";
import { fileFitsUploadLimit } from "./composerAttachmentFiles";
import { composerFloatingLayerProps } from "./composerEventScope";
import type { PreparingComposerImage } from "./preparingComposerImages";
import {
  attachVideoThumbnail,
  buildAttachmentVideoAsset,
  buildExpandedImagePreview,
  type ExpandedImagePreview,
} from "./ExpandedImagePreview";
import type { EditedImage } from "./ImageAnnotationOverlay";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { SnapShotAttachmentDetails } from "./SnapShotAttachmentDetails";

// Fork: smaller than the timeline's SnapShot tiles, so they take less of the composer.
const COMPOSER_SNAP_SHOT_FRAME_CLASS =
  "relative h-24 w-40 max-w-full overflow-hidden rounded-lg border border-border/80";
import { prepareVideoFirstFrame } from "../../lib/videoFirstFrame";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useAssetUrlState } from "../../assets/assetUrls";
import { COMPOSER_FILE_PREVIEW_DIALOG_ID } from "../../lib/previewFocus";
import { primaryServerKeybindingsAtom } from "~/state/server";

function ComposerAttachmentUploadProgress({
  id,
  upload,
  fallback,
}: {
  id: string;
  upload: AttachmentUploadState | undefined;
  fallback?: string;
}) {
  return useAttachmentUploadProgress(id, upload) ?? fallback ?? null;
}

function ComposerImageFallback() {
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Image attachment`}
      className="flex size-full items-center justify-center p-3 text-secondary-label"
    >
      <ImageIcon aria-hidden="true" className="size-4" />
    </span>
  );
}

function ComposerVideoThumbnail({ file }: { file: File }) {
  const setVideo = (video: HTMLVideoElement | null) => {
    if (!video) return;
    return attachVideoThumbnail(video, file);
  };

  return <ComposerVideoFrame ref={setVideo} />;
}

/** A draft restored after reload has no local bytes, only its uploaded copy. */
function ComposerUploadedVideoThumbnail({
  environmentId,
  attachmentId,
  name,
  mimeType,
}: {
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly name: string;
  readonly mimeType: string;
}) {
  const { resource } = buildAttachmentVideoAsset(environmentId, {
    id: attachmentId,
    name,
    mimeType,
  });
  const assetUrl = useAssetUrlState(environmentId, resource);
  return <ComposerVideoFrame src={assetUrl._tag === "Success" ? assetUrl.url : undefined} />;
}

function ComposerVideoFrame({
  ref,
  src,
}: {
  readonly ref?: Ref<HTMLVideoElement>;
  readonly src?: string | undefined;
}) {
  return (
    <video
      ref={ref}
      src={src}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      onLoadedMetadata={(event) => prepareVideoFirstFrame(event.currentTarget)}
      className="pointer-events-none absolute inset-0 size-full object-cover"
    />
  );
}

function SnapShotAttachmentFrame({
  animationId,
  animationSource,
  arrival,
  animateArrival,
  className,
  ...props
}: ComponentProps<"div"> & {
  readonly animationId?: string | undefined;
  readonly animationSource?: SnapShotSource | undefined;
  readonly arrival?: boolean | undefined;
  readonly animateArrival?: boolean | undefined;
}) {
  const frameRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the mounted tile into view and registers it as the SnapShot animation destination
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || (!animationId && !arrival)) return;
    frame.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (!animationId) return;

    return scheduleSnapShotAnimationDestination(animationId, () =>
      setSnapShotAnimationDestination(animationId, frame, animationSource),
    );
  }, [animationId, animationSource, arrival]);

  return (
    <div
      ref={frameRef}
      className={cn(
        animateArrival &&
          !animationId &&
          "origin-center transition-[opacity,scale] duration-300 ease-drawer starting:scale-95 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:scale-100 motion-reduce:starting:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

/** Image, SnapShot and video tiles above the composer editor. */
export function ComposerAttachmentMediaRow({
  images,
  expandedImages,
  preparingImages,
  videos,
  pendingSnapShotAnimations,
  pendingSnapShotIds,
  uncommittedSnapShotIds,
  nonPersistedImageIds,
  snapShotAnimations,
  supportsAttachmentUploads,
  maxFileAttachmentBytes,
  environmentId,
  attachmentDraftTarget,
  canOperateThread,
  onExpandImage,
  onCopySnapshot,
  onSaveImageEdit,
  onFileOpen,
  onRemoveImage,
  onRemoveFile,
}: {
  readonly images: ReadonlyArray<ComposerImageAttachment>;
  readonly expandedImages: ReadonlyArray<ComposerImageAttachment>;
  readonly preparingImages: ReadonlyArray<PreparingComposerImage>;
  readonly videos: ReadonlyArray<ComposerFileAttachment>;
  readonly pendingSnapShotAnimations: ReadonlyArray<PendingSnapShotAnimation>;
  readonly pendingSnapShotIds: ReadonlyArray<string>;
  readonly uncommittedSnapShotIds: ReadonlyArray<string>;
  readonly nonPersistedImageIds: ReadonlyArray<string>;
  readonly snapShotAnimations: boolean;
  readonly supportsAttachmentUploads: boolean;
  readonly maxFileAttachmentBytes: number | null;
  readonly environmentId: EnvironmentId;
  readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperateThread: boolean;
  readonly onCopySnapshot: (imageId: string) => Promise<void>;
  readonly onSaveImageEdit: (imageId: string, file: File) => Promise<EditedImage | null>;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly onFileOpen: (attachment: ChatFileAttachment) => void;
  readonly onRemoveImage: (imageId: string) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  const pendingSnapShotIdSet = new Set(pendingSnapShotIds);
  const nonPersistedImageIdSet = new Set(nonPersistedImageIds);
  const tiles: {
    id: string;
    image: ComposerImageAttachment | PreparingComposerImage;
    ready: ComposerImageAttachment | null;
  }[] = expandedImages.map((image) => ({ id: image.id, image, ready: image }));
  // A preparing image's tile sits where the image will join the draft, ahead of ones added later.
  for (const image of preparingImages) {
    tiles.splice(addedOrderIndex(tiles, image.addition), 0, { id: image.id, image, ready: null });
  }
  return (
    <div
      className={cn(
        "mb-3 flex max-w-full gap-2",
        pendingSnapShotIds.length > 0 ||
          expandedImages.some((image) => image.source?.kind === "snap-shot")
          ? "snap-x snap-proximity overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          : "flex-wrap",
      )}
    >
      {/* A preparing image renders through the same tile, keyed by the id its compressed image
          takes, so the thumbnail element survives the swap. */}
      {tiles
        .map(({ image, ready }) => {
          const upload =
            ready && supportsAttachmentUploads ? uploadsByImageId[image.id] : undefined;
          const source = ready?.source;
          const snapShotAnimationPending =
            source?.kind === "snap-shot" && pendingSnapShotIdSet.has(image.id);
          const snapShotArrival =
            source?.kind === "snap-shot" && shouldAnimateSnapShotArrival(source.capturedAt);
          return (
            <SnapShotAttachmentFrame
              key={image.id}
              data-chat-composer-expanded-image="true"
              aria-hidden={snapShotAnimationPending || undefined}
              inert={snapShotAnimationPending || undefined}
              arrival={snapShotArrival}
              animateArrival={snapShotAnimations && !snapShotAnimationPending && snapShotArrival}
              animationId={snapShotAnimationPending ? image.id : undefined}
              animationSource={snapShotAnimationPending ? source : undefined}
              className={cn(
                "group/attachment shrink-0 snap-start bg-background",
                source?.kind === "snap-shot"
                  ? COMPOSER_SNAP_SHOT_FRAME_CLASS
                  : "relative h-16 w-16 overflow-hidden rounded-lg border border-border/80",
                snapShotAnimationPending && "invisible",
              )}
            >
              {!ready || ready.previewUrl ? (
                <button
                  type="button"
                  className={cn("h-full w-full", ready && "cursor-zoom-in")}
                  aria-label={gt`Preview ${{ name: image.name }}`}
                  disabled={!ready}
                  onClick={() => {
                    const preview = buildExpandedImagePreview(
                      images,
                      image.id,
                      onCopySnapshot,
                      onSaveImageEdit,
                    );
                    if (!preview) return;
                    onExpandImage(preview);
                  }}
                >
                  <ComposerImageThumbnail
                    file={image.file}
                    alt={image.name}
                    className="h-full w-full object-cover"
                    fallback={
                      ready && isHeicImageFile({ name: ready.name, type: ready.mimeType }) ? (
                        <AttachmentImage
                          name={ready.name}
                          mimeType={ready.mimeType}
                          src={ready.previewUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ComposerImageFallback />
                      )
                    }
                  />
                </button>
              ) : (
                <ComposerImageFallback />
              )}
              {source?.kind === "snap-shot" ? (
                <SnapShotAttachmentDetails
                  source={source}
                  onCopySnapshot={ready ? () => onCopySnapshot(ready.id) : undefined}
                  className={cn(
                    upload?.status === "uploading" && "bottom-4",
                    upload?.status === "failed" && "bottom-8",
                  )}
                />
              ) : null}
              {nonPersistedImageIdSet.has(image.id) && (
                <SharedTooltipTrigger
                  render={
                    <span
                      role="img"
                      aria-label={gt`Draft attachment may not persist`}
                      className="absolute left-1 top-1 inline-flex items-center justify-center rounded bg-background/85 p-0.5 text-warning-foreground"
                    >
                      <CircleAlertIcon className="size-3" />
                    </span>
                  }
                  label={
                    <>
                      <T>
                        Draft attachment could not be saved locally and may be lost on navigation.
                      </T>
                    </>
                  }
                />
              )}
              {(!ready || upload?.status === "uploading") && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/85 px-1 text-center text-3xs text-foreground">
                  {upload?.status === "uploading" ? (
                    <ComposerAttachmentUploadProgress id={image.id} upload={upload} />
                  ) : (
                    gt({
                      context: "attachment status while an image is being processed",
                    })`Preparing`
                  )}
                </span>
              )}
              {ready && upload?.status === "failed" && (
                <SharedTooltipTrigger
                  render={
                    <Button
                      variant="overlay"
                      size="icon-xs"
                      className="absolute bottom-1 left-1"
                      onClick={() =>
                        retryAttachmentUpload({
                          environmentId,
                          image: ready,
                          draftTarget: attachmentDraftTarget,
                        })
                      }
                      disabled={!canOperateThread}
                      aria-label={gt`Retry upload for ${{ name: image.name }}`}
                    />
                  }
                  label={attachmentUploadFailureText(upload, messages)}
                >
                  <RefreshIcon />
                </SharedTooltipTrigger>
              )}
              <span
                className={cn(
                  "pointer-events-none absolute right-1 top-1 flex",
                  source?.kind === "snap-shot" &&
                    "opacity-0 transition-opacity pointer-coarse:opacity-100 group-hover/attachment:opacity-100 group-focus-within/attachment:opacity-100",
                )}
              >
                <Button
                  variant="media-close"
                  size="icon-xs"
                  className="pointer-events-auto pointer-coarse:after:hidden"
                  onClick={() => onRemoveImage(image.id)}
                  aria-label={gt`Remove ${{ name: image.name }}`}
                >
                  <XIcon />
                </Button>
              </span>
            </SnapShotAttachmentFrame>
          );
        })
        .concat(
          uncommittedSnapShotIds.map((captureId) => (
            <SnapShotAttachmentFrame
              key={captureId}
              aria-hidden="true"
              animationId={captureId}
              animationSource={
                pendingSnapShotAnimations.find((capture) => capture.id === captureId)?.source
              }
              className={cn(
                COMPOSER_SNAP_SHOT_FRAME_CLASS,
                "invisible shrink-0 snap-start bg-background",
              )}
            />
          )),
        )}
      {videos.map((file) => {
        const fileCanUpload =
          supportsAttachmentUploads &&
          fileFitsUploadLimit(file, maxFileAttachmentBytes, environmentId);
        const upload = fileCanUpload ? uploadsByImageId[file.id] : undefined;
        const thumbnail = file.file ? (
          <ComposerVideoThumbnail file={file.file} />
        ) : file.uploadedAttachmentId && file.uploadEnvironmentId ? (
          <ComposerUploadedVideoThumbnail
            environmentId={file.uploadEnvironmentId}
            attachmentId={file.uploadedAttachmentId}
            name={file.name}
            mimeType={file.mimeType}
          />
        ) : null;
        return (
          <div
            key={file.id}
            className="relative h-16 w-16 shrink-0 snap-start overflow-hidden rounded-lg border border-border/80 bg-black"
          >
            <button
              type="button"
              className="flex h-full w-full cursor-zoom-in flex-col items-center justify-center gap-1 px-1 text-white"
              aria-label={gt`Play ${{ name: file.name }}`}
              onClick={() => {
                if (file.file !== null) {
                  const preview = buildExpandedImagePreview([file], file.id);
                  if (preview) onExpandImage(preview);
                  return;
                }
                if (!file.uploadedAttachmentId) return;
                onFileOpen({ ...file, id: file.uploadedAttachmentId });
              }}
            >
              {thumbnail && (
                <>
                  {thumbnail}
                  <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/10" />
                </>
              )}
              <PlayIcon className="relative z-10 size-4 fill-current drop-shadow-md" />
            </button>
            {upload?.status === "uploading" && (
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-background/85 px-1 text-center text-3xs text-foreground">
                <ComposerAttachmentUploadProgress id={file.id} upload={upload} />
              </span>
            )}
            {upload?.status === "failed" && (
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="overlay"
                    size="icon-xs"
                    className="absolute bottom-1 left-1"
                    onClick={() =>
                      retryAttachmentUpload({
                        environmentId,
                        image: file,
                        draftTarget: attachmentDraftTarget,
                      })
                    }
                    disabled={!canOperateThread}
                    aria-label={gt`Retry upload for ${{ name: file.name }}`}
                  />
                }
                label={attachmentUploadFailureText(upload, messages)}
              >
                <RefreshIcon />
              </SharedTooltipTrigger>
            )}
            <Button
              variant="media-close"
              size="icon-xs"
              className="absolute right-1 top-1 pointer-coarse:after:hidden"
              onClick={() => onRemoveFile(file.id)}
              aria-label={gt`Remove ${{ name: file.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

/** Non-media file attachments, listed under the media row. */
export function ComposerAttachmentFileList({
  files,
  resolvedTheme,
  supportsAttachmentUploads,
  maxFileAttachmentBytes,
  fileStagingLimit,
  environmentId,
  attachmentDraftTarget,
  canOperateThread,
  onPreviewFile,
  onRemoveFile,
  className,
}: {
  readonly className?: string;
  readonly files: ReadonlyArray<ComposerFileAttachment>;
  readonly resolvedTheme: "light" | "dark";
  readonly supportsAttachmentUploads: boolean;
  readonly maxFileAttachmentBytes: number | null;
  readonly fileStagingLimit: number | null;
  readonly environmentId: EnvironmentId;
  readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperateThread: boolean;
  readonly onPreviewFile: (fileId: string) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useFormattingLocale();
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  return (
    <div className={cn("mb-3 flex flex-col gap-1", className)}>
      {files.map((file) => {
        const fileCanUpload =
          supportsAttachmentUploads &&
          fileFitsUploadLimit(file, maxFileAttachmentBytes, environmentId);
        const upload = fileCanUpload ? uploadsByImageId[file.id] : undefined;
        const needsReattach = composerFileNeedsReattach(file);
        const canReattachFile = fileStagingLimit !== null && file.sizeBytes <= fileStagingLimit;
        return (
          <div
            key={file.id}
            className="flex min-w-0 items-center gap-2 py-1 text-sm text-foreground"
          >
            <PierreEntryIcon pathValue={file.name} kind="file" theme={resolvedTheme} />
            <button
              type="button"
              disabled={needsReattach}
              dir={textDirection(file.name)}
              className="min-w-0 flex-1 truncate text-left hover:underline focus-visible:outline-2"
              onClick={() => onPreviewFile(file.id)}
            >
              {file.name}
            </button>
            <span className="shrink-0 text-xs text-secondary-label">
              {needsReattach ? (
                canReattachFile ? (
                  gt`Attach again`
                ) : (
                  gt`Remove to send`
                )
              ) : upload?.status === "uploading" ? (
                <ComposerAttachmentUploadProgress
                  id={file.id}
                  upload={upload}
                  fallback={formatAttachmentSize(file.sizeBytes, messages, locale)}
                />
              ) : (
                formatAttachmentSize(file.sizeBytes, messages, locale)
              )}
            </span>
            {!needsReattach && upload?.status === "failed" ? (
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() =>
                      retryAttachmentUpload({
                        environmentId,
                        image: file,
                        draftTarget: attachmentDraftTarget,
                      })
                    }
                    disabled={!canOperateThread}
                    aria-label={gt`Retry upload for ${{ name: file.name }}`}
                  />
                }
                label={attachmentUploadFailureText(upload, messages)}
              >
                <RefreshIcon />
              </SharedTooltipTrigger>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => onRemoveFile(file.id)}
              aria-label={gt`Remove ${{ name: file.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export function ComposerFilePreviewDialog({
  file,
  onRemove,
  onPreviewFileIdChange,
}: {
  readonly file: ComposerFileAttachment;
  readonly onRemove: (fileId: string) => void;
  readonly onPreviewFileIdChange: (fileId: string | null) => void;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const onClose = () => onPreviewFileIdChange(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup
        id={COMPOSER_FILE_PREVIEW_DIALOG_ID}
        onKeyDown={(event) => passFindToCode(event, keybindings)}
        {...composerFloatingLayerProps}
        className="h-[min(85vh,52rem)] max-w-4xl overflow-hidden"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{file.name}</DialogTitle>
        <AttachmentFilePreview
          key={file.id}
          name={file.name}
          mimeType={file.mimeType}
          sizeBytes={file.sizeBytes}
          file={file.file}
          origin={gt({ context: "where an attachment comes from: the unsent message" })`Draft`}
          {...(file.uploadedAttachmentId && file.uploadEnvironmentId
            ? {
                asset: {
                  environmentId: file.uploadEnvironmentId,
                  attachmentId: file.uploadedAttachmentId,
                },
              }
            : {})}
          onRemove={() => {
            onRemove(file.id);
            onClose();
          }}
          onClose={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}

/** Thumbnails beside the single-line prompt while the composer rests. */
const RAIL_TILE_CLASS =
  "relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/70 bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
// Fork: which band shows a preview or count; the composer's width picks the band.
const WIDE_ONLY_CLASS = "@max-composer-wide/composer-surface:hidden";
const NARROW_ONLY_CLASS = "@composer-wide/composer-surface:hidden";

function bandClassName(
  index: number,
  counts: ReturnType<typeof getComposerAttachmentPreviewCounts>,
) {
  const wide = index < counts.wide.visibleCount;
  const narrow = index < counts.narrow.visibleCount;
  return wide && narrow
    ? undefined
    : wide
      ? WIDE_ONLY_CLASS
      : narrow
        ? NARROW_ONLY_CLASS
        : "hidden";
}

function RailImageThumbnail({
  image,
  resolvedTheme,
}: {
  readonly image: ComposerImageAttachment;
  readonly resolvedTheme: "light" | "dark";
}) {
  const icon = (
    <PierreEntryIcon
      pathValue={image.name}
      kind="file"
      theme={resolvedTheme}
      className="m-auto size-3.5"
    />
  );
  if (!image.previewUrl) return icon;
  return (
    <ComposerImageThumbnail
      file={image.file}
      alt=""
      className="size-full object-cover"
      fallback={
        isHeicImageFile({ name: image.name, type: image.mimeType }) ? (
          <AttachmentImage
            name={image.name}
            mimeType={image.mimeType}
            src={image.previewUrl}
            alt=""
            className="size-full object-cover"
          />
        ) : (
          icon
        )
      }
    />
  );
}

/**
 * Fork: the composer's attachments as 28px previews beside its actions, the same footprint for
 * images and files. +N opens the whole list, where every item can be previewed or removed.
 */
export function ComposerAttachmentRail({
  images,
  allImages,
  files,
  resolvedTheme,
  supportsAttachmentUploads,
  maxFileAttachmentBytes,
  fileStagingLimit,
  environmentId,
  attachmentDraftTarget,
  canOperateThread,
  onExpandImage,
  onCopySnapshot,
  onSaveImageEdit,
  onPreviewFile,
  onRemoveImage,
  onRemoveFile,
}: {
  readonly images: ReadonlyArray<ComposerImageAttachment>;
  readonly allImages: ReadonlyArray<ComposerImageAttachment>;
  readonly files: ReadonlyArray<ComposerFileAttachment>;
  readonly resolvedTheme: "light" | "dark";
  readonly supportsAttachmentUploads: boolean;
  readonly maxFileAttachmentBytes: number | null;
  readonly fileStagingLimit: number | null;
  readonly environmentId: EnvironmentId;
  readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperateThread: boolean;
  readonly onCopySnapshot: (imageId: string) => Promise<void>;
  readonly onSaveImageEdit: (imageId: string, file: File) => Promise<EditedImage | null>;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly onPreviewFile: (fileId: string) => void;
  readonly onRemoveImage: (imageId: string) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  const [listOpen, setListOpen] = useState(false);
  const total = images.length + files.length;
  // Removing the last hidden item leaves nothing behind +N, so the list closes with it.
  if (listOpen && total <= 1) setListOpen(false);
  const counts = getComposerAttachmentPreviewCounts(total);
  const expandImage = (imageId: string) => {
    const preview = buildExpandedImagePreview(allImages, imageId, onCopySnapshot, onSaveImageEdit);
    if (preview) onExpandImage(preview);
  };
  const removeButton = (name: string, onRemove: () => void) => (
    <button
      type="button"
      className="absolute -end-1 top-0 flex size-3.5 cursor-pointer items-center justify-center rounded-full bg-foreground text-background opacity-0 outline-none transition-opacity group-hover/rail-item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
      aria-label={gt`Remove ${{ name }}`}
      onPointerDown={(event) => event.preventDefault()}
      onClick={onRemove}
    >
      <XIcon aria-hidden="true" className="size-2.5" />
    </button>
  );
  const tiles = [
    ...images.map((image) => (
      <span key={image.id} className="group/rail-item relative flex shrink-0">
        <button
          type="button"
          className={cn(RAIL_TILE_CLASS, "cursor-zoom-in")}
          aria-label={gt`Preview ${{ name: image.name }}`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => expandImage(image.id)}
        >
          <RailImageThumbnail image={image} resolvedTheme={resolvedTheme} />
        </button>
        {removeButton(image.name, () => onRemoveImage(image.id))}
      </span>
    )),
    ...files.map((file) => {
      const needsAttention =
        composerFileNeedsReattach(file) || uploadsByImageId[file.id]?.status === "failed";
      return (
        <span key={file.id} className="group/rail-item relative flex shrink-0">
          <button
            type="button"
            className={cn(RAIL_TILE_CLASS, "cursor-pointer")}
            aria-label={gt`Preview ${{ name: file.name }}`}
            onPointerDown={(event) => event.preventDefault()}
            // A file that must be attached again or failed to upload has its fix in the list.
            onClick={() => (needsAttention ? setListOpen(true) : onPreviewFile(file.id))}
          >
            <PierreEntryIcon
              pathValue={file.name}
              kind="file"
              theme={resolvedTheme}
              className="m-auto size-3.5"
            />
            {needsAttention ? (
              <CircleAlertIcon
                aria-hidden="true"
                className="absolute end-0.5 bottom-0.5 size-2.5 text-destructive-foreground"
              />
            ) : null}
          </button>
          {removeButton(file.name, () => onRemoveFile(file.id))}
        </span>
      );
    }),
  ];
  return (
    <div
      data-chat-composer-resting-images="true"
      className="me-auto flex shrink-0 items-center gap-0.75 pe-1"
    >
      {tiles.map((tile, index) => {
        const className = bandClassName(index, counts);
        return className ? (
          <span key={tile.key} className={cn("flex", className)}>
            {tile}
          </span>
        ) : (
          tile
        );
      })}
      {counts.narrow.overflowCount > 0 ? (
        <Popover open={listOpen} onOpenChange={setListOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                className={cn(
                  RAIL_TILE_CLASS,
                  "cursor-pointer font-medium text-secondary-label text-xs tabular-nums hover:bg-muted",
                  counts.wide.overflowCount === 0 && NARROW_ONLY_CLASS,
                )}
              />
            }
            aria-label={gt`${plural(
              { count: total },
              {
                one: part`Show all ${{ count: total }} attachment`,
                other: part`Show all ${{ count: total }} attachments`,
              },
            )}`}
            onPointerDown={(event) => event.preventDefault()}
          >
            {counts.wide.overflowCount > 0 ? (
              <span className={NARROW_ONLY_CLASS}>+{counts.narrow.overflowCount}</span>
            ) : null}
            {counts.wide.overflowCount > 0 ? (
              <span className={WIDE_ONLY_CLASS}>+{counts.wide.overflowCount}</span>
            ) : (
              <span>+{counts.narrow.overflowCount}</span>
            )}
          </PopoverTrigger>
          <PopoverPopup
            side="top"
            align="end"
            padding="compact"
            className="w-56"
            {...composerFloatingLayerProps}
          >
            <div className="flex flex-col gap-0.5">
              {images.map((image) => (
                <div key={image.id} className="flex min-w-0 items-center gap-2 text-sm">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => {
                      setListOpen(false);
                      expandImage(image.id);
                    }}
                  >
                    <span className={cn(RAIL_TILE_CLASS, "size-6")}>
                      <RailImageThumbnail image={image} resolvedTheme={resolvedTheme} />
                    </span>
                    <span className="min-w-0 flex-1 truncate" dir={textDirection(image.name)}>
                      {image.name}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => onRemoveImage(image.id)}
                    aria-label={gt`Remove ${{ name: image.name }}`}
                  >
                    <XIcon />
                  </Button>
                </div>
              ))}
              {files.length > 0 ? (
                <ComposerAttachmentFileList
                  files={files}
                  resolvedTheme={resolvedTheme}
                  supportsAttachmentUploads={supportsAttachmentUploads}
                  maxFileAttachmentBytes={maxFileAttachmentBytes}
                  fileStagingLimit={fileStagingLimit}
                  environmentId={environmentId}
                  attachmentDraftTarget={attachmentDraftTarget}
                  canOperateThread={canOperateThread}
                  className="mb-0"
                  onPreviewFile={(fileId) => {
                    setListOpen(false);
                    onPreviewFile(fileId);
                  }}
                  onRemoveFile={onRemoveFile}
                />
              ) : null}
            </div>
          </PopoverPopup>
        </Popover>
      ) : null}
    </div>
  );
}

/** Attachments of the queued message being edited; they are already uploaded. */
export function ComposerQueuedAttachmentRow({
  attachments,
  environmentId,
  onOpen,
  onRemove,
}: {
  readonly environmentId: EnvironmentId;
  readonly onOpen: (file: ChatFileAttachment) => void;
  readonly attachments: ReadonlyArray<{
    readonly attachment: ChatAttachment;
    readonly url: string | null;
  }>;
  readonly onRemove: (attachmentId: string) => void;
}) {
  const gt = useGT();
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      {attachments.map(({ attachment, url }) => {
        if (isQueuedFileAttachment(attachment)) {
          const duration = voiceMessageDuration(attachment);
          if (duration !== null) {
            return (
              <InlineAudioPreview
                key={attachment.id}
                name={attachment.name}
                voiceDuration={duration}
                environmentId={environmentId}
                resource={{
                  _tag: "attachment",
                  attachmentId: attachment.id,
                  fileName: attachment.name,
                  mimeType: attachment.mimeType,
                  disposition: "inline",
                }}
                onOpen={() => onOpen(attachment)}
                onRemove={() => onRemove(attachment.id)}
              />
            );
          }
        }
        return (
          <div
            key={attachment.id}
            className="relative h-16 w-16 overflow-hidden rounded-lg border border-border/80 bg-background"
          >
            {attachment.type === "image" && url ? (
              <img src={url} alt={attachment.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center px-1 text-center text-3xs text-secondary-label">
                {attachment.name}
              </div>
            )}
            <Button
              variant="media-close"
              size="icon-xs"
              className="absolute right-1 top-1 pointer-coarse:after:hidden"
              onClick={() => onRemove(attachment.id)}
              aria-label={gt`Remove ${{ name: attachment.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

// Kept outside the composer footer: on mobile the picker blurs the editor and the
// footer unmounts, and a detached input never delivers its change event.
export function ComposerAttachInput({
  ref,
  onPickFiles,
}: {
  readonly ref: Ref<HTMLInputElement>;
  readonly onPickFiles: (files: File[]) => void;
}) {
  return (
    <input
      ref={ref}
      type="file"
      multiple
      className="hidden"
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        onPickFiles(files);
      }}
    />
  );
}

export function ComposerAttachButton({
  onOpenPicker,
  onPickFolder,
  onAddSecret,
}: {
  readonly onOpenPicker: () => void;
  /** Present when a folder can be attached; the button then opens a menu. */
  readonly onPickFolder?: (() => void) | undefined;
  /** Present when the environment can keep a key out of chat; the button then opens a menu. */
  readonly onAddSecret?: (() => void) | undefined;
}) {
  const gt = useGT();
  // The clip's weight sits in its upper loop; 1px down reads as centered on the row.
  const icon = <PaperclipIcon className="translate-y-px" />;
  if (onPickFolder === undefined && onAddSecret === undefined) {
    return (
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onPointerDown={(event) => event.preventDefault()}
            onClick={onOpenPicker}
            aria-label={gt`Attach files`}
          />
        }
        label={
          <>
            <T>Attach files</T>
          </>
        }
      >
        {icon}
      </SharedTooltipTrigger>
    );
  }
  const label =
    onAddSecret === undefined
      ? gt`Attach files or a folder`
      : onPickFolder === undefined
        ? gt`Attach files or a secret`
        : gt`Attach`;
  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={<Button type="button" variant="ghost" size="icon-sm" aria-label={label} />}
          />
        }
        label={label}
      >
        {icon}
      </SharedTooltipTrigger>
      <MenuPopup align="start" {...composerFloatingLayerProps}>
        <MenuItem onClick={onOpenPicker}>
          <FileIcon />
          <T context="attach menu item, opens a file picker">Files…</T>
        </MenuItem>
        {onPickFolder ? (
          <MenuItem onClick={onPickFolder}>
            <FolderIcon />
            <T context="attach menu item, opens a folder picker">Folder…</T>
          </MenuItem>
        ) : null}
        {onAddSecret ? (
          <MenuItem onClick={onAddSecret}>
            <KeyRoundIcon />
            <T context="attach menu item, opens a dialog to add an API key or password to the message">
              Secret…
            </T>
          </MenuItem>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
