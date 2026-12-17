import {
  memo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { useGT } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileIcon,
  ImageIcon,
  Maximize2Icon,
  MessageSquarePlusIcon,
  Minimize2Icon,
  PencilIcon,
  TextIcon,
  XIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import type { ExpandedImageItem, ExpandedImagePreview } from "./ExpandedImagePreview";
import { resolveExternalWebLinkHost } from "./externalLinkContextMenu";
import { useAssetUrlRefresh, useAssetUrlState } from "../../assets/assetUrls";
import { OpenMediaLink } from "../media/OpenMediaLink";
import {
  MediaActions,
  type MediaActionSource,
  useMediaActions,
  useMediaTransfer,
} from "../media/MediaActions";
import type { AttachPreviewFile } from "../media/mediaContent";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { isContextMenuOpen } from "../../contextMenuFallback";
import {
  SnapShotAccessibilityData,
  SnapShotCopyButton,
  SnapShotContentsButton,
  snapShotAccessibilityDetails,
} from "./SnapShotAttachmentDetails";
import { useViewerFullScreen } from "./useViewerFullScreen";
import { ZoomableImage, type ZoomableImageHandle } from "./ZoomableImage";
import {
  type EditedImage,
  ImageAnnotationOverlay,
  type ImageAnnotationStatus,
} from "./ImageAnnotationOverlay";
import { composerFloatingLayerProps } from "./composerEventScope";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { expandedImageKey } from "./ExpandedImagePreview";
import { registerChatOverlay } from "./threadOverlayRetention";
import { mediaReferenceFileName } from "@t3tools/client-runtime/media-reference";
import { mediaMimeType, mediaMimeTypeFromExtension } from "@t3tools/shared/mediaPreview";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

interface ExpandedImageDialogProps {
  preview: ExpandedImagePreview;
  onClose: () => void;
  onAttachFile?: AttachPreviewFile | undefined;
}

function AttachPreviewFileButton(props: {
  readonly source: MediaActionSource;
  readonly disabled: boolean;
  readonly onAttach: AttachPreviewFile;
}) {
  const gt = useGT();
  const { readAttachmentFile, canReadMedia } = useMediaActions(props.source);
  const [attaching, setAttaching] = useState(false);
  const disabled = props.disabled || !canReadMedia || attaching;
  const label = gt`Add to chat`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          aria-label={label}
          aria-disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setAttaching(true);
            void props.onAttach(readAttachmentFile).finally(() => setAttaching(false));
          }}
          size="icon"
          variant="ghost-muted"
        />
      }
      label={label}
    >
      <MessageSquarePlusIcon aria-hidden="true" />
    </SharedTooltipTrigger>
  );
}

// Fork: the media menu's open, copy and save actions as toolbar buttons. Narrow windows keep the menu.
function MediaToolbarActions(props: {
  readonly source: MediaActionSource;
  readonly originalUrl?: string | undefined;
  readonly unavailable: boolean;
  /** A snapshot's own copy button replaces the plain image copy. */
  readonly hideCopy: boolean;
}) {
  const gt = useGT();
  const { transfer, canSave, canCopy } = useMediaTransfer(props.source);
  const { onOpenFile } = props.source;
  const isImage = props.source.kind === "image";
  return (
    <div className="contents max-sm:hidden">
      {onOpenFile ? (
        <ToolbarButton label={gt`Open in file viewer`} onClick={onOpenFile}>
          <FileIcon aria-hidden="true" />
        </ToolbarButton>
      ) : null}
      {props.originalUrl ? (
        <SharedTooltipTrigger
          render={
            <Button
              aria-label={gt`Open original`}
              size="icon"
              variant="ghost-muted"
              render={<a href={props.originalUrl} target="_blank" rel="noopener noreferrer" />}
            />
          }
          label={gt`Open original`}
        >
          <ExternalLinkIcon aria-hidden="true" />
        </SharedTooltipTrigger>
      ) : null}
      {isImage && !props.hideCopy ? (
        <ToolbarButton
          label={gt`Copy image`}
          disabled={props.unavailable || !canCopy}
          onClick={() => void transfer("copy-image")}
        >
          <CopyIcon aria-hidden="true" />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        label={isImage ? gt`Save image` : gt`Save video`}
        disabled={props.unavailable || !canSave}
        onClick={() => void transfer("save")}
      >
        <DownloadIcon aria-hidden="true" />
      </ToolbarButton>
    </div>
  );
}

function ToolbarButton({ label, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <SharedTooltipTrigger
      render={
        <Button type="button" aria-label={label} size="icon" variant="ghost-muted" {...props} />
      }
      label={label}
    />
  );
}

const EXPANDED_MEDIA_STATE_CLASS_NAME =
  "flex aspect-auto h-48 min-h-0 w-[min(var(--media-width),32rem)] flex-col items-center justify-center gap-3 rounded-lg border border-border/70 bg-black p-6 text-center text-sm text-white shadow-2xl";

function ExpandedMediaFailure({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className={EXPANDED_MEDIA_STATE_CLASS_NAME}>
      {children}
    </div>
  );
}

function itemMimeType(item: ExpandedImageItem): string | undefined {
  if (item.mimeType) return item.mimeType;
  const reference = item.actionsSource?.reference;
  const fileName = reference && mediaReferenceFileName(reference);
  if (fileName) {
    return mediaMimeTypeFromExtension(fileName.slice(fileName.lastIndexOf("."))) ?? undefined;
  }
  return mediaMimeType(item.src ?? "") ?? undefined;
}

function ExpandedVideo({ item }: { readonly item: ExpandedImageItem }) {
  const asset = item.actionsSource?.asset;
  const assetUrl = useAssetUrlState(asset?.environmentId ?? null, asset?.resource ?? null);
  const refreshAssetUrl = useAssetUrlRefresh(asset?.environmentId ?? null, asset?.resource ?? null);
  const src = asset
    ? assetUrl._tag === "Success"
      ? assetUrl.url + (item.srcFragment ?? "")
      : null
    : item.src;
  return (
    <MediaVideoPlayer
      src={src}
      label={item.name}
      sourceFailed={assetUrl._tag === "Failure"}
      originalUrl={item.originalUrl}
      preload="metadata"
      autoPlay={item.autoPlay ?? true}
      className="block max-h-[var(--media-height)] max-w-[var(--media-width)] text-center"
      videoClassName="aspect-auto max-h-[var(--media-height)] w-auto max-w-[var(--media-width)] rounded-lg border border-border/70 shadow-2xl"
      stateClassName={EXPANDED_MEDIA_STATE_CLASS_NAME}
      onRetry={asset ? refreshAssetUrl : undefined}
    />
  );
}

export const ExpandedImageDialog = memo(function ExpandedImageDialog({
  preview,
  onClose,
  onAttachFile,
}: ExpandedImageDialogProps) {
  const gt = useGT();
  const [imageOffset, setImageOffset] = useState(0);
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const [accessibilityDetailsSrc, setAccessibilityDetailsSrc] = useState<string | null>(null);
  const zoomableImageRef = useRef<ZoomableImageHandle>(null);
  const [zoomControls, setZoomControls] = useState<HTMLElement | null>(null);
  const fullScreen = useViewerFullScreen();
  // Drawing happens in place over the current image, so the preview around it never moves.
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState<ImageAnnotationStatus>({
    dirty: false,
    saving: false,
  });
  // A saved edit replaces the draft's bytes; show them here without reopening the preview.
  const [editedImages, setEditedImages] = useState<Readonly<Record<number, EditedImage>>>({});
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [returnFocus] = useState(() => {
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return { target, focusVisible: target?.matches(":focus-visible") ?? false };
  });
  // The host unmounts the dialog outright, so Base UI never runs finalFocus. Without
  // this, focus stays on the removed dialog, and the composer that owned the opener
  // reads that as a blur and rests. Preserve mouse focus when Escape closes it.
  const close = () => {
    flushSync(onClose);
    const { target, focusVisible } = returnFocus;
    if (target?.isConnected) target.focus({ preventScroll: true, focusVisible });
  };
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Fork: a pinch (a ctrlKey wheel) anywhere in the viewer zooms the image, never the page.
  // React's onWheel is passive and cannot stop the browser's own zoom.
  const attachPinchZoom = (popup: HTMLDivElement | null) => {
    if (!popup) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (!editing) zoomableImageRef.current?.wheel(event);
    };
    popup.addEventListener("wheel", wheel, { passive: false });
    return () => popup.removeEventListener("wheel", wheel);
  };
  // Only a press that starts and ends on the empty area closes; a drag across it does not.
  const emptyAreaPressRef = useRef(false);
  const imageCount = preview.images.length;
  const index =
    imageCount > 0 ? (((preview.index + imageOffset) % imageCount) + imageCount) % imageCount : 0;
  const shownItem = preview.images[index];
  // Fork: thread-gallery images carry only their asset; mint a URL when one is shown.
  const pendingAsset =
    shownItem && shownItem.type !== "video" && shownItem.src === null
      ? shownItem.actionsSource?.asset
      : undefined;
  const pendingAssetUrl = useAssetUrlState(
    pendingAsset?.environmentId ?? null,
    pendingAsset?.resource ?? null,
  );
  const pendingAssetSrc =
    pendingAsset && pendingAssetUrl._tag === "Success"
      ? pendingAssetUrl.url + (shownItem?.srcFragment ?? "")
      : null;
  const previewItem =
    shownItem && pendingAssetSrc !== null
      ? {
          ...shownItem,
          src: pendingAssetSrc,
          ...(shownItem.actionsSource
            ? { actionsSource: { ...shownItem.actionsSource, src: pendingAssetSrc } }
            : {}),
        }
      : shownItem;
  const pendingAssetLoading = pendingAsset !== undefined && pendingAssetUrl._tag === "Loading";
  const editedImage = editedImages[index];
  const item =
    previewItem && editedImage
      ? {
          ...previewItem,
          src: editedImage.src,
          name: editedImage.file.name,
          mimeType: editedImage.file.type,
          ...(previewItem.edit
            ? {
                edit: {
                  ...previewItem.edit,
                  file: editedImage.file,
                  name: editedImage.file.name,
                  mimeType: editedImage.file.type,
                },
              }
            : {}),
        }
      : previewItem;
  const source: MediaActionSource = item?.actionsSource ?? {
    kind: item?.type === "video" ? "video" : "image",
    name: item?.name ?? gt`Media`,
    src: item?.src ?? null,
  };
  const openFile = source.onOpenFile;
  const actionsSource: MediaActionSource = openFile
    ? {
        ...source,
        onOpenFile: () => {
          openFile();
          close();
        },
      }
    : source;

  const exitEdit = () => {
    // Commit the exit before focusing so the hidden header and its draw button show again.
    flushSync(() => {
      setEditing(false);
      setEditStatus({ dirty: false, saving: false });
    });
    editButtonRef.current?.focus({ preventScroll: true });
  };
  const cancelEdit = () => {
    if (!editStatus.saving) exitEdit();
  };

  const navigateImage = (direction: -1 | 1) => {
    if (editing) {
      if (editStatus.dirty) return;
      exitEdit();
    }
    setImageOffset((current) => current + direction);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || isContextMenuOpen() || event.target instanceof HTMLVideoElement)
      return;
    if (
      event.key.toLowerCase() === "f" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) fullScreen.toggle();
      return;
    }
    if (
      !editing &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      zoomableImageRef.current?.key(event.key)
    ) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (imageCount <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      navigateImage(-1);
      return;
    }
    if (event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    navigateImage(1);
  };

  if (!item) return null;
  const isVideo = item.type === "video";
  const editTarget = editing && !isVideo ? item.edit : undefined;
  const imageUnavailable = item.src === null || failedImageSrc === item.src;
  const openOriginalLink =
    item.originalUrl && resolveExternalWebLinkHost(item.originalUrl) !== null ? (
      <OpenMediaLink originalUrl={item.originalUrl} />
    ) : null;
  const accessibilityDetails = item.source ? snapShotAccessibilityDetails(item.source) : undefined;
  const showingAccessibilityDetails =
    Boolean(accessibilityDetails) && accessibilityDetailsSrc === item.src;
  const contentsLabel = showingAccessibilityDetails
    ? gt`Show screenshot`
    : accessibilityDetails?.format === "json"
      ? gt`Show accessibility JSON`
      : gt`Show extracted text`;

  return (
    <Dialog
      open
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // Escape belongs to an open context menu first.
        if (eventDetails.reason === "escape-key" && isContextMenuOpen()) {
          eventDetails.cancel();
          return;
        }
        // Fork: Escape leaves full screen first. The browser handles its own; this covers the rest.
        if (eventDetails.reason === "escape-key" && fullScreen.mode !== "off") {
          eventDetails.cancel();
          fullScreen.exit();
          return;
        }
        // While drawing, Escape cancels the drawing and nothing else closes the preview.
        if (editing) {
          eventDetails.cancel();
          if (eventDetails.reason === "escape-key") cancelEdit();
          return;
        }
        close();
      }}
    >
      <DialogPopup
        {...composerFloatingLayerProps}
        variant="media"
        mediaControlsPlacement="inside"
        showCloseButton={false}
        bottomStickOnMobile={false}
        // Fork: a pop-up over most of the window, or all of it in full screen.
        mediaLayout={fullScreen.mode === "off" ? "popup" : fullScreen.mode}
        className="row-start-1 h-full max-h-full w-full max-w-full"
        ref={attachPinchZoom}
        onKeyDown={onKeyDown}
        initialFocus={closeButtonRef}
        finalFocus={() => returnFocus.target}
      >
        <DialogTitle className="sr-only">
          {isVideo ? gt`Expanded video preview` : gt`Expanded image preview`}
        </DialogTitle>
        <MediaActions source={actionsSource} showTooltip={false}>
          <div
            className={cn(
              "isolate flex size-full min-h-0 flex-col bg-popover outline-none",
              fullScreen.mode === "off" && "rounded-xl border border-border shadow-2xl",
            )}
          >
            <div className="flex h-11 shrink-0 items-center gap-1 px-2">
              <div className={cn("flex min-w-0 flex-1 items-center gap-1", editing && "invisible")}>
                <span
                  className="me-auto flex min-w-0 items-center gap-2 ps-1 text-sm font-medium"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <span className="truncate">{item.name}</span>
                  {imageCount > 1 ? (
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {gt`${{ position: index + 1 }} / ${{ total: imageCount }}`}
                    </span>
                  ) : null}
                </span>
                {accessibilityDetails && item.source ? (
                  <ToolbarButton
                    label={contentsLabel}
                    aria-pressed={showingAccessibilityDetails}
                    onClick={() =>
                      setAccessibilityDetailsSrc(showingAccessibilityDetails ? null : item.src)
                    }
                  >
                    {showingAccessibilityDetails ? (
                      <ImageIcon aria-hidden="true" />
                    ) : (
                      <TextIcon aria-hidden="true" />
                    )}
                  </ToolbarButton>
                ) : item.source ? (
                  <SnapShotContentsButton source={item.source} side="bottom" />
                ) : null}
                {onAttachFile ? (
                  <AttachPreviewFileButton
                    source={actionsSource}
                    disabled={
                      (item.src === null && actionsSource.asset === undefined) ||
                      (!isVideo && failedImageSrc === item.src)
                    }
                    onAttach={onAttachFile}
                  />
                ) : null}
                {item.edit && !isVideo ? (
                  <ToolbarButton
                    ref={editButtonRef}
                    label={gt`Draw on image`}
                    disabled={showingAccessibilityDetails || imageUnavailable}
                    onClick={() => setEditing(true)}
                  >
                    <PencilIcon aria-hidden="true" />
                  </ToolbarButton>
                ) : null}
                {item.onCopySnapshot && (
                  <SnapShotCopyButton onCopy={item.onCopySnapshot} side="bottom" />
                )}
                <MediaToolbarActions
                  source={actionsSource}
                  originalUrl={openOriginalLink ? item.originalUrl : undefined}
                  unavailable={!isVideo && imageUnavailable}
                  hideCopy={Boolean(item.onCopySnapshot)}
                />
                <div ref={setZoomControls} className="flex shrink-0 items-center sm:mx-1" />
              </div>
              <ToolbarButton
                label={fullScreen.mode === "off" ? gt`Full screen (F)` : gt`Exit full screen (F)`}
                onClick={fullScreen.toggle}
              >
                {fullScreen.mode === "off" ? (
                  <Maximize2Icon aria-hidden="true" />
                ) : (
                  <Minimize2Icon aria-hidden="true" />
                )}
              </ToolbarButton>
              <Button
                type="button"
                ref={closeButtonRef}
                size="icon"
                variant="ghost-muted"
                onClick={editing ? cancelEdit : close}
                aria-label={
                  editing
                    ? gt`Cancel drawing`
                    : isVideo
                      ? gt`Close video preview`
                      : gt`Close image preview`
                }
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
            <div
              className={cn(
                "relative flex min-h-0 flex-1 items-center justify-center bg-muted [--media-height:100cqh] [--media-width:100cqw] [container-type:size]",
                // The drawing toolbar floats above the image, over the hidden part of the row above.
                !editing && "overflow-hidden",
                fullScreen.mode === "off" && "rounded-b-xl",
              )}
              onPointerDown={(event) => {
                emptyAreaPressRef.current = event.target === event.currentTarget;
              }}
              // A press released on the image still clicks this area, their common ancestor.
              onPointerUp={(event) => {
                if (event.target !== event.currentTarget) emptyAreaPressRef.current = false;
              }}
              onClick={(event) => {
                const pressed = emptyAreaPressRef.current && event.target === event.currentTarget;
                emptyAreaPressRef.current = false;
                if (pressed && !editing && fullScreen.mode === "off") close();
              }}
            >
              {item.type === "video" ? (
                <ExpandedVideo key={index} item={item} />
              ) : showingAccessibilityDetails ? (
                accessibilityDetails ? (
                  <SnapShotAccessibilityData
                    details={accessibilityDetails}
                    className="h-[min(var(--media-height),40rem)] w-[min(var(--media-width),42rem)] transition-opacity duration-140 ease-out starting:opacity-0 rounded-lg border border-border/70 bg-background p-4 text-xs leading-5 shadow-2xl motion-reduce:transition-none"
                  />
                ) : null
              ) : pendingAssetLoading ? (
                <div
                  role="status"
                  aria-label={gt`Loading image`}
                  className={EXPANDED_MEDIA_STATE_CLASS_NAME}
                />
              ) : item.src === null || failedImageSrc === item.src ? (
                <ExpandedMediaFailure>
                  <p>
                    {openOriginalLink
                      ? gt`This image could not be loaded.`
                      : gt`Image unavailable. The file may have been moved or deleted.`}
                  </p>
                  {openOriginalLink}
                </ExpandedMediaFailure>
              ) : (
                <ZoomableImage
                  ref={zoomableImageRef}
                  controlsContainer={zoomControls}
                  key={`${index}:${item.src}`}
                  src={item.src}
                  name={item.name}
                  mimeType={itemMimeType(item)}
                  onError={() => {
                    setFailedImageSrc(item.src);
                    setEditing(false);
                    setEditStatus({ dirty: false, saving: false });
                  }}
                  overlay={
                    editTarget ? (
                      <ImageAnnotationOverlay
                        target={editTarget}
                        onStatusChange={setEditStatus}
                        onSaved={(edited) => {
                          setEditedImages((current) => ({ ...current, [index]: edited }));
                          exitEdit();
                        }}
                        onExit={exitEdit}
                      />
                    ) : undefined
                  }
                />
              )}
              {imageCount > 1 && (
                <div className="absolute inset-y-0 left-2 z-20 my-auto h-fit">
                  <Button
                    type="button"
                    size="icon"
                    variant="glass"
                    aria-label={gt`Previous media`}
                    disabled={editing && editStatus.dirty}
                    onClick={() => navigateImage(-1)}
                  >
                    <ChevronLeftIcon aria-hidden="true" />
                  </Button>
                </div>
              )}
              {imageCount > 1 && (
                <div className="absolute inset-y-0 right-2 z-20 my-auto h-fit">
                  <Button
                    type="button"
                    size="icon"
                    variant="glass"
                    aria-label={gt`Next media`}
                    disabled={editing && editStatus.dirty}
                    onClick={() => navigateImage(1)}
                  >
                    <ChevronRightIcon aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        </MediaActions>
      </DialogPopup>
    </Dialog>
  );
});

// Keep preview state outside ChatView to isolate dialog renders.
type ExpandedImagePreviewState = {
  readonly threadKey: string;
  readonly preview: ExpandedImagePreview;
  readonly fromTimeline: boolean;
} | null;

const expandedImagePreviewAtom = Atom.make<ExpandedImagePreviewState>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("chat:expanded-image-preview"),
);

function ownedSrc(state: ExpandedImagePreviewState): string | null {
  const item = state?.preview.images[state.preview.index];
  return item?.ownsSrc === true ? item.src : null;
}

// The preview owns a blob URL made for it, so whatever replaces it releases that URL.
function setExpandedImagePreview(next: ExpandedImagePreviewState): void {
  const previous = ownedSrc(appAtomRegistry.get(expandedImagePreviewAtom));
  appAtomRegistry.set(expandedImagePreviewAtom, next);
  if (previous !== null && previous !== ownedSrc(next)) URL.revokeObjectURL(previous);
}

export function openExpandedImagePreview(
  threadKey: string,
  preview: ExpandedImagePreview,
  fromTimeline = false,
): void {
  setExpandedImagePreview({ threadKey, preview, fromTimeline });
}

function closeExpandedImagePreview(): void {
  setExpandedImagePreview(null);
}

// Leaving the thread's route (or the chat view) drops its preview.
registerChatOverlay((shown) => {
  const current = appAtomRegistry.get(expandedImagePreviewAtom);
  if (current !== null && !shown(current.threadKey)) closeExpandedImagePreview();
});

export function ExpandedImageDialogHost({
  threadKey,
  onAttachFile,
}: {
  readonly threadKey: string;
  readonly onAttachFile?: AttachPreviewFile | undefined;
}) {
  const state = useAtomValue(expandedImagePreviewAtom);
  if (state?.threadKey !== threadKey) return null;
  const { preview, fromTimeline } = state;
  return (
    <ExpandedImageDialog
      key={expandedImageKey(preview)}
      preview={preview}
      onClose={closeExpandedImagePreview}
      onAttachFile={fromTimeline ? onAttachFile : undefined}
    />
  );
}
