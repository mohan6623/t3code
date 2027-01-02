import {
  memo,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { getMessages, useGT } from "gt-react";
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
  PinIcon,
  TextIcon,
  XIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { useCloseOnBack } from "../ui/open-popups";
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
import * as Atom from "effect/reactivity/Atom";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { expandedImageKey } from "./ExpandedImagePreview";
import { registerChatOverlay } from "./threadOverlayRetention";
import { mediaReferenceFileName } from "@t3tools/client-runtime/media-reference";
import {
  isWorkspaceImagePreviewPath,
  mediaMimeType,
  mediaMimeTypeFromExtension,
} from "@t3tools/shared/mediaPreview";
import { mediaFileReference } from "@t3tools/client-runtime/media-reference";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { resolvePathLinkTarget } from "@t3tools/shared/fileLinks";
import { workspaceAssetResource } from "../files/filePreviewMode";
import { useRightPanelStore } from "~/rightPanelStore";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useOwnerWindow } from "../../lib/ownerWindow";
import * as Schema from "effect/Schema";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { toastManager } from "../ui/toast";

/** Fork: whether the viewer's toolbar stays shown or hides while you look at the image. */
export const VIEWER_TOOLBAR_PINNED_KEY = "t3code:image-viewer:toolbar-pinned";
const TOOLBAR_IDLE_MS = 1800;
// After a zoom or a pan, the hand settling on the mouse is not a request for the toolbar.
const TOOLBAR_QUIET_MS = 600;
const TOOLBAR_EDGE_PX = 64;
const TOOLBAR_REVEAL_MOVE_PX = 8;

/**
 * Fork: what Done does with a drawing on an image that is not a draft: the copy goes to the
 * message box with the cursor, and the original stays as it was. Change it here.
 */
const DRAWING_DONE = { attach: true, close: true, focusComposer: true } as const;

/** Fork: a press here is outside the image and its controls, so it closes the viewer. */
function closesViewer(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest(
      "button, a, input, textarea, select, video, audio, [role=region], [data-viewer-keep]",
    ) === null
  );
}

interface ExpandedImageDialogProps {
  preview: ExpandedImagePreview;
  onClose: () => void;
  onAttachFile?: AttachPreviewFile | undefined;
}

function AttachPreviewFileButton(props: {
  readonly source: MediaActionSource;
  readonly disabled: boolean;
  readonly onAttach: AttachPreviewFile;
  readonly itemKey: number;
}) {
  const gt = useGT();
  const { readAttachmentFile, canReadMedia } = useMediaActions(props.source);
  const [attachingKeys, setAttachingKeys] = useState<ReadonlySet<number>>(() => new Set());
  const attaching = attachingKeys.has(props.itemKey);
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
            setAttachingKeys((current) => new Set(current).add(props.itemKey));
            void props.onAttach(readAttachmentFile).finally(() => {
              setAttachingKeys((current) => {
                const next = new Set(current);
                next.delete(props.itemKey);
                return next;
              });
            });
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
  const ownerWindow = useOwnerWindow();
  const [returnFocus] = useState(() => {
    const target = ownerWindow.document.activeElement as HTMLElement | null;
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
  // Fork: only a press that starts and ends outside the image closes; a drag never does.
  const outsidePressRef = useRef<{ x: number; y: number } | null>(null);
  const [toolbarPinned, setToolbarPinned] = useLocalStorage(
    VIEWER_TOOLBAR_PINNED_KEY,
    false,
    Schema.Boolean,
  );
  // Drawing keeps the toolbar in its row: its tools float above the image, in that room.
  const toolbarDocked = toolbarPinned || editing;
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const toolbarRef = useRef<{
    timer: number | undefined;
    quietUntil: number;
    hovering: boolean;
    keyboard: boolean;
    tabbed: boolean;
    anchor: { x: number; y: number } | null;
  }>({
    timer: undefined,
    quietUntil: 0,
    hovering: false,
    keyboard: false,
    tabbed: false,
    anchor: null,
  });
  const scheduleToolbarHide = () => {
    const toolbar = toolbarRef.current;
    window.clearTimeout(toolbar.timer);
    toolbar.timer = window.setTimeout(() => {
      if (!toolbar.hovering && !toolbar.keyboard) setToolbarHidden(true);
    }, TOOLBAR_IDLE_MS);
  };
  const revealToolbar = () => {
    toolbarRef.current.anchor = null;
    setToolbarHidden(false);
    scheduleToolbarHide();
  };
  const hideToolbarForGesture = () => {
    const toolbar = toolbarRef.current;
    window.clearTimeout(toolbar.timer);
    toolbar.quietUntil = performance.now() + TOOLBAR_QUIET_MS;
    toolbar.anchor = null;
    if (!toolbar.hovering && !toolbar.keyboard) setToolbarHidden(true);
  };
  const attachToolbar = (element: HTMLDivElement | null) => {
    if (!element) return;
    scheduleToolbarHide();
    return () => window.clearTimeout(toolbarRef.current.timer);
  };
  const onViewerPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (toolbarDocked || event.pointerType !== "mouse") return;
    const toolbar = toolbarRef.current;
    // A pan's moves, and the ones just after a zoom, never bring the toolbar back.
    if (event.buttons !== 0 || performance.now() < toolbar.quietUntil) {
      toolbar.anchor = null;
      return;
    }
    if (event.clientY - event.currentTarget.getBoundingClientRect().top < TOOLBAR_EDGE_PX) {
      window.clearTimeout(toolbar.timer);
      toolbar.anchor = null;
      setToolbarHidden(false);
      return;
    }
    if (!toolbarHidden) {
      scheduleToolbarHide();
      return;
    }
    const point = { x: event.clientX, y: event.clientY };
    const anchor = toolbar.anchor;
    if (!anchor) {
      toolbar.anchor = point;
      return;
    }
    if (Math.hypot(point.x - anchor.x, point.y - anchor.y) >= TOOLBAR_REVEAL_MOVE_PX) {
      revealToolbar();
    }
  };
  // Fork: images that are not drafts are drawn on as a copy; the original is never changed.
  const [drawingCopy, setDrawingCopy] = useState<{ index: number; file: File } | null>(null);
  const [preparingDrawing, setPreparingDrawing] = useState(false);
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
  const { readAttachmentFile } = useMediaActions(actionsSource);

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
  // Drawing is a layer of its own: Back leaves it first, then closes the preview.
  useCloseOnBack(editing && !editStatus.saving, exitEdit);
  // A save cannot be cancelled. Its own watcher takes that Back, so drawing watches again if it fails.
  useCloseOnBack(editStatus.saving, () => {});

  const navigateImage = (direction: -1 | 1) => {
    if (editing) {
      if (editStatus.dirty) return;
      exitEdit();
    }
    setImageOffset((current) => current + direction);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") toolbarRef.current.tabbed = true;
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
  const copyTarget =
    drawingCopy?.index === index
      ? {
          file: drawingCopy.file,
          name: drawingCopy.file.name,
          mimeType: drawingCopy.file.type,
          save: async (file: File) => ({ src: item.src ?? "", file }),
        }
      : undefined;
  const editTarget = editing && !isVideo ? (item.edit ?? copyTarget) : undefined;
  const canDraw = !isVideo && (item.edit !== undefined || onAttachFile !== undefined);
  const startDrawing = () => {
    if (item.edit) {
      zoomableImageRef.current?.rememberPan();
      setEditing(true);
      return;
    }
    if (!onAttachFile || preparingDrawing) return;
    const drawnIndex = index;
    setPreparingDrawing(true);
    void readAttachmentFile()
      .then(
        (file) => {
          setDrawingCopy({ index: drawnIndex, file });
          zoomableImageRef.current?.rememberPan();
          setEditing(true);
        },
        async (error: unknown) => {
          toastManager.add({
            type: "error",
            title: gt`Unable to draw on image`,
            description: thrownErrorMessage(error, await getMessages()) ?? undefined,
          });
        },
      )
      .finally(() => setPreparingDrawing(false));
  };
  const finishDrawing = (edited: EditedImage) => {
    if (DRAWING_DONE.attach && onAttachFile) {
      void onAttachFile(async () => edited.file, { focus: DRAWING_DONE.focusComposer });
    }
    if (DRAWING_DONE.close) {
      // The message box takes the cursor, so focus does not go back to the opener.
      if (DRAWING_DONE.focusComposer && onAttachFile) flushSync(onClose);
      else close();
      return;
    }
    setEditedImages((current) => ({ ...current, [index]: edited }));
    exitEdit();
  };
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
          if (eventDetails.reason === "escape-key") {
            // Base UI skips preventDefault on a cancelled close. Chromium would also fire the preview's CloseWatcher.
            eventDetails.event.preventDefault();
            cancelEdit();
          }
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
        onPointerMove={onViewerPointerMove}
        onPointerDown={(event) => {
          toolbarRef.current.tabbed = false;
          outsidePressRef.current =
            event.button === 0 &&
            !editing &&
            !isContextMenuOpen() &&
            event.currentTarget.contains(event.target as Node) &&
            closesViewer(event.target)
              ? { x: event.clientX, y: event.clientY }
              : null;
        }}
        onClick={(event) => {
          const press = outsidePressRef.current;
          outsidePressRef.current = null;
          if (
            !press ||
            editing ||
            !event.currentTarget.contains(event.target as Node) ||
            !closesViewer(event.target) ||
            Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4
          )
            return;
          close();
        }}
        initialFocus={closeButtonRef}
        finalFocus={() => returnFocus.target}
      >
        <DialogTitle className="sr-only">
          {isVideo ? gt`Expanded video preview` : gt`Expanded image preview`}
        </DialogTitle>
        <MediaActions source={actionsSource} showTooltip={false}>
          <div
            className={cn(
              "relative isolate flex size-full min-h-0 flex-col bg-popover outline-none",
              fullScreen.mode === "off" && "rounded-xl border border-border shadow-2xl",
            )}
          >
            {/* Fork: unpinned, the toolbar floats over the image and steps aside while you look. */}
            <div
              ref={attachToolbar}
              role="group"
              aria-label={gt`Image viewer`}
              data-state={
                toolbarPinned ? "pinned" : toolbarDocked || !toolbarHidden ? "shown" : "hidden"
              }
              className={cn(
                "flex h-11 shrink-0 items-center gap-1 px-2",
                !toolbarDocked &&
                  "absolute inset-x-0 top-0 z-30 bg-popover/90 backdrop-blur-md transition-opacity duration-150 ease-out motion-reduce:transition-none",
                !toolbarDocked && fullScreen.mode === "off" && "rounded-t-xl",
                !toolbarDocked && toolbarHidden && "opacity-0",
              )}
              onPointerEnter={(event) => {
                if (event.pointerType !== "mouse" || event.buttons !== 0) return;
                toolbarRef.current.hovering = true;
                window.clearTimeout(toolbarRef.current.timer);
                setToolbarHidden(false);
              }}
              onPointerLeave={(event) => {
                if (event.pointerType !== "mouse") return;
                toolbarRef.current.hovering = false;
                scheduleToolbarHide();
              }}
              onFocus={() => {
                const toolbar = toolbarRef.current;
                if (!toolbar.tabbed) return;
                toolbar.keyboard = true;
                window.clearTimeout(toolbar.timer);
                setToolbarHidden(false);
              }}
              onBlur={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                toolbarRef.current.keyboard = false;
                scheduleToolbarHide();
              }}
            >
              <div className={cn("flex min-w-0 flex-1 items-center gap-1", editing && "invisible")}>
                <span
                  data-viewer-keep
                  className="me-auto flex min-w-0 items-center gap-2 ps-1 text-sm font-medium"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <span dir="auto" className="truncate">
                    {item.name}
                  </span>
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
                    itemKey={index}
                    disabled={
                      (item.src === null && actionsSource.asset === undefined) ||
                      (!isVideo && failedImageSrc === item.src)
                    }
                    onAttach={onAttachFile}
                  />
                ) : null}
                {canDraw ? (
                  <ToolbarButton
                    ref={editButtonRef}
                    label={gt`Draw on image`}
                    disabled={showingAccessibilityDetails || imageUnavailable || preparingDrawing}
                    onClick={startDrawing}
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
                <ToolbarButton
                  label={gt`Keep toolbar shown`}
                  aria-pressed={toolbarPinned}
                  onClick={() => {
                    setToolbarPinned(!toolbarPinned);
                    if (toolbarPinned) revealToolbar();
                  }}
                >
                  <PinIcon
                    aria-hidden="true"
                    className={toolbarPinned ? "fill-current" : undefined}
                  />
                </ToolbarButton>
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
                fullScreen.mode === "off" && (toolbarDocked ? "rounded-b-xl" : "rounded-xl"),
              )}
            >
              {item.type === "video" ? (
                <ExpandedVideo key={index} item={item} />
              ) : showingAccessibilityDetails ? (
                accessibilityDetails ? (
                  <div data-viewer-keep className="contents">
                    <SnapShotAccessibilityData
                      details={accessibilityDetails}
                      className="h-[min(var(--media-height),40rem)] w-[min(var(--media-width),42rem)] transition-opacity duration-140 ease-out starting:opacity-0 rounded-lg border border-border/70 bg-background p-4 text-xs leading-5 shadow-2xl motion-reduce:transition-none"
                    />
                  </div>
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
                  onGesture={hideToolbarForGesture}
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
                          if (!item.edit) {
                            finishDrawing(edited);
                            return;
                          }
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
type ExpandedImagePreviewState =
  | {
      readonly threadKey: string;
      readonly preview: ExpandedImagePreview;
      readonly fromTimeline: boolean;
    }
  // Fork: a workspace image, which the thread's host resolves against its workspace.
  | { readonly threadKey: string; readonly workspacePath: string }
  | null;

const expandedImagePreviewAtom = Atom.make<ExpandedImagePreviewState>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("chat:expanded-image-preview"),
);

function ownedSrc(state: ExpandedImagePreviewState): string | null {
  if (!state || !("preview" in state)) return null;
  const item = state.preview.images[state.preview.index];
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

// Fork: threads whose chat view can show a workspace image in the pop-up right now.
const workspaceImageHosts = new Map<string, number>();

/** Fork: opens a workspace image in the pop-up; false when only the file panel can show it. */
export function openWorkspaceImagePreview(threadRef: ScopedThreadRef, path: string): boolean {
  const threadKey = scopedThreadKey(threadRef);
  if (!isWorkspaceImagePreviewPath(path) || !workspaceImageHosts.has(threadKey)) return false;
  setExpandedImagePreview({ threadKey, workspacePath: path });
  return true;
}

/** Fork: images from the file list, file search and mentions open in the pop-up, the rest in the panel. */
export function openWorkspaceFile(threadRef: ScopedThreadRef, path: string): void {
  if (openWorkspaceImagePreview(threadRef, path)) return;
  useRightPanelStore.getState().openFile(threadRef, path);
}

interface WorkspaceImageHost {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly workspaceRoot: string;
  readonly draft: boolean;
}

function workspaceImagePreview(path: string, host: WorkspaceImageHost): ExpandedImagePreview {
  const absolutePath = resolvePathLinkTarget(path, host.workspaceRoot);
  const reference = mediaFileReference(absolutePath, host.workspaceRoot);
  const media = workspaceAssetResource({
    kind: "media-file",
    threadRef: host.threadRef,
    draft: host.draft,
    workspaceRoot: host.workspaceRoot,
    absolutePath,
  });
  // A missing workspace image must not fall back to the same path on the client.
  const resource =
    media._tag === "media-file" && reference.relativePath !== undefined
      ? { ...media, hostOnly: true as const }
      : media;
  const name = mediaReferenceFileName(reference) ?? path;
  return {
    images: [
      {
        src: null,
        name,
        actionsSource: {
          kind: "image",
          name,
          src: null,
          reference,
          asset: { environmentId: host.environmentId, resource },
          onOpenFile: () => useRightPanelStore.getState().openFile(host.threadRef, path),
        },
      },
    ],
    index: 0,
  };
}

export function ExpandedImageDialogHost({
  threadKey,
  onAttachFile,
  workspace,
}: {
  readonly threadKey: string;
  readonly onAttachFile?: AttachPreviewFile | undefined;
  readonly workspace?: WorkspaceImageHost | undefined;
}) {
  const state = useAtomValue(expandedImagePreviewAtom);
  const canShowWorkspaceImages = workspace !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this view with openWorkspaceImagePreview, a module-level registry outside React
  useEffect(() => {
    if (!canShowWorkspaceImages) return;
    workspaceImageHosts.set(threadKey, (workspaceImageHosts.get(threadKey) ?? 0) + 1);
    return () => {
      const count = (workspaceImageHosts.get(threadKey) ?? 1) - 1;
      if (count > 0) workspaceImageHosts.set(threadKey, count);
      else workspaceImageHosts.delete(threadKey);
    };
  }, [threadKey, canShowWorkspaceImages]);
  if (state?.threadKey !== threadKey) return null;
  if ("workspacePath" in state) {
    if (!workspace) return null;
    const preview = workspaceImagePreview(state.workspacePath, workspace);
    return (
      <ExpandedImageDialog
        key={state.workspacePath}
        preview={preview}
        onClose={closeExpandedImagePreview}
        onAttachFile={onAttachFile}
      />
    );
  }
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
