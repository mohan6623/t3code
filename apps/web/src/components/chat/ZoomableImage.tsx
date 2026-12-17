import { useGT } from "gt-react";
import { MinusIcon, PlusIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import {
  onWindowControlsOverlayGeometryChange,
  windowControlsOverlayHeight,
} from "../../lib/windowControlsOverlay";

import { useOwnerWindow } from "~/lib/ownerWindow";
import { AttachmentImage } from "../media/AttachmentImage";
import { Button } from "../ui/button";
import { cancelDetachedImage } from "../media/cancelDetachedImage";

const MAX_ZOOM = 8;
// Fork: the viewer fills the window; these match the dialog's --media-width and --media-height.
const VIEWER_RESERVED_HEIGHT = 88;
const VIEWER_RESERVED_WIDTH = { narrow: 32, wide: 120 };

/** Fork: one wheel step's zoom, as a pinch (a ctrlKey wheel) or Ctrl+scroll reports it. */
export function wheelZoomFactor(
  event: Pick<WheelEvent, "deltaY" | "deltaMode">,
  pageHeight: number,
) {
  const delta =
    event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1);
  return Math.exp(-delta * 0.01);
}

// Subtract the caption strip, matching dialog CSS's --native-titlebar-height.
function readViewerSize(view: Window) {
  return { width: view.innerWidth, height: view.innerHeight - windowControlsOverlayHeight(view) };
}

const viewerSizes = new WeakMap<Window, ReturnType<typeof readViewerSize>>();

// Cached so an unchanged size keeps its identity: a new one resets the zoom.
function getViewerSize(view: Window) {
  const next = readViewerSize(view);
  const viewerSize = viewerSizes.get(view);
  if (next.width === viewerSize?.width && next.height === viewerSize.height) return viewerSize;
  viewerSizes.set(view, next);
  return next;
}

function subscribeViewerSize(view: Window, onChange: () => void) {
  view.addEventListener("resize", onChange);
  // Fullscreen caption-strip changes may not emit resize.
  const stopOverlayListener = onWindowControlsOverlayGeometryChange(onChange, view);
  return () => {
    view.removeEventListener("resize", onChange);
    stopOverlayListener();
  };
}

/** The shown image's natural size, for an overlay drawn in its pixel space. */
export const ZoomableImageNaturalSize = createContext({ width: 0, height: 0 });

export interface ZoomableImageHandle {
  /** Pans a zoomed image with the arrows and zooms with +, - and 0; false leaves the key alone. */
  key: (key: string) => boolean;
  /** Fork: a pinch anywhere in the viewer zooms around the fingers. */
  wheel: (event: WheelEvent) => void;
}

export function ZoomableImage({
  src,
  name,
  mimeType,
  onError,
  overlay,
  ref,
}: {
  src: string;
  name: string;
  mimeType?: string | undefined;
  onError: () => void;
  /** Covers the image at its fitted size; zoom and pan are off while it is shown. */
  overlay?: ReactNode;
  ref?: Ref<ZoomableImageHandle>;
}) {
  const gt = useGT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const view = useOwnerWindow();
  const viewerSize = useSyncExternalStore(
    (onChange) => subscribeViewerSize(view, onChange),
    () => getViewerSize(view),
  );
  const [zoomState, setZoom] = useState(1);
  const zoom = overlay ? 1 : zoomState;
  // A resized viewer refits the image.
  const [zoomViewerSize, setZoomViewerSize] = useState(viewerSize);
  if (zoomViewerSize !== viewerSize) {
    setZoomViewerSize(viewerSize);
    setZoom(1);
  }
  const dragRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  // In short windows, move the image down to make room for the toolbar without shrinking it as much.
  const toolbarSpace = overlay && viewerSize.width < 768 ? 128 : 0;
  const availableHeight = viewerSize.height - VIEWER_RESERVED_HEIGHT - toolbarSpace;
  const toolbarOffset = Math.min(toolbarSpace, Math.max(0, 100 - availableHeight));
  const maxHeight = Math.max(1, availableHeight + toolbarOffset);
  const reservedWidth =
    viewerSize.width >= 640 ? VIEWER_RESERVED_WIDTH.wide : VIEWER_RESERVED_WIDTH.narrow;
  // A vector scales without loss, and an SVG without width and height reports a tiny default size.
  const fit = Math.min(
    mimeType === "image/svg+xml" ? Infinity : 1,
    (viewerSize.width - reservedWidth) / (naturalSize.width || 1),
    maxHeight / (naturalSize.height || 1),
  );
  const width = naturalSize.width * fit * zoom;
  const height = naturalSize.height * fit * zoom;

  const changeZoom = (next: number, point?: { x: number; y: number }) => {
    const viewport = viewportRef.current;
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    if (!viewport || overlay || zoom === clamped) return;
    const bounds = viewport.getBoundingClientRect();
    // A pinch beside the image zooms toward its nearest edge.
    const x = point
      ? Math.min(viewport.clientWidth, Math.max(0, point.x - bounds.left))
      : viewport.clientWidth / 2;
    const y = point
      ? Math.min(viewport.clientHeight, Math.max(0, point.y - bounds.top))
      : viewport.clientHeight / 2;
    const anchorX = (viewport.scrollLeft + x) / zoom;
    const anchorY = (viewport.scrollTop + y) / zoom;
    const clientX = bounds.left + x;
    const clientY = bounds.top + y;
    // The new size must be laid out before the scroll position can keep the anchor in place.
    flushSync(() => setZoom(clamped));
    const resized = viewport.getBoundingClientRect();
    viewport.scrollLeft = anchorX * clamped - (clientX - resized.left);
    viewport.scrollTop = anchorY * clamped - (clientY - resized.top);
  };

  useImperativeHandle(
    ref,
    () => ({
      key(key) {
        const viewport = viewportRef.current;
        if (!viewport || overlay) return false;
        if (key === "+" || key === "=") {
          changeZoom(zoom * 1.5);
          return true;
        }
        if (key === "-") {
          changeZoom(zoom / 1.5);
          return true;
        }
        if (key === "0") {
          changeZoom(1);
          return true;
        }
        if (zoom <= 1) return false;
        // A vertical scrollbar alone must not swallow gallery navigation.
        if (
          (key === "ArrowLeft" || key === "ArrowRight") &&
          viewport.scrollWidth <= viewport.offsetWidth
        )
          return false;
        switch (key) {
          case "ArrowLeft":
            viewport.scrollLeft -= 40;
            break;
          case "ArrowRight":
            viewport.scrollLeft += 40;
            break;
          case "ArrowUp":
            viewport.scrollTop -= 40;
            break;
          case "ArrowDown":
            viewport.scrollTop += 40;
            break;
          default:
            return false;
        }
        return true;
      },
      wheel(event) {
        const viewport = viewportRef.current;
        if (!viewport || event.deltaY === 0) return;
        changeZoom(zoom * wheelZoomFactor(event, viewport.clientHeight), {
          x: event.clientX,
          y: event.clientY,
        });
      },
    }),
    [zoom, overlay],
  );

  const percent = Math.round(zoom * 100);
  const attachViewport = (viewport: HTMLDivElement) => {
    viewportRef.current = viewport;
    setMounted(true);
    return () => {
      viewportRef.current = null;
    };
  };
  return (
    <div className="relative min-w-0" style={{ marginTop: toolbarOffset }}>
      <div
        ref={attachViewport}
        role="region"
        aria-label={gt`${{ name }}, zoomable image`}
        aria-description={gt`Click to zoom in or return to fit. Pinch or Ctrl+scroll to zoom, scroll or drag to pan. Use Enter to toggle zoom, plus or minus to zoom, and 0 to fit.`}
        tabIndex={0}
        className="max-w-[var(--media-width)] overflow-auto overscroll-contain rounded-lg bg-background shadow-2xl ring-1 ring-border/70 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
        style={{
          width: width || undefined,
          height: height || undefined,
          maxHeight,
          cursor: zoom > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in",
        }}
        onClick={(event) => {
          // Pointer capture emits a click after dragging; preserve zoom.
          if (suppressClickRef.current || event.detail > 1) return;
          changeZoom(zoom > 1 ? 1 : 2, { x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!event.repeat) changeZoom(zoom > 1 ? 1 : 2);
          }
        }}
        onPointerDown={(event) => {
          if (dragRef.current) return;
          suppressClickRef.current = false;
          if (event.pointerType !== "mouse" || event.button !== 0 || zoom <= 1) return;
          const viewport = event.currentTarget;
          const bounds = viewport.getBoundingClientRect();
          if (
            event.clientX - bounds.left >= viewport.clientWidth ||
            event.clientY - bounds.top >= viewport.clientHeight
          )
            return;
          dragRef.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            left: viewport.scrollLeft,
            top: viewport.scrollTop,
          };
          viewport.setPointerCapture(event.pointerId);
          setDragging(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) {
            suppressClickRef.current = true;
          }
          event.currentTarget.scrollLeft = drag.left - (event.clientX - drag.x);
          event.currentTarget.scrollTop = drag.top - (event.clientY - drag.y);
        }}
        onPointerUp={(event) => {
          if (dragRef.current?.pointerId !== event.pointerId) return;
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          dragRef.current = null;
          setDragging(false);
        }}
        onLostPointerCapture={(event) => {
          if (dragRef.current?.pointerId !== event.pointerId) return;
          dragRef.current = null;
          setDragging(false);
        }}
      >
        <AttachmentImage
          ref={cancelDetachedImage}
          name={name}
          mimeType={mimeType}
          // A discarded render never attaches the ref that cancels the download.
          src={mounted ? src : undefined}
          alt={name}
          draggable={false}
          className="block max-w-none select-none"
          style={
            naturalSize.width ? { width, height } : { maxWidth: "var(--media-width)", maxHeight }
          }
          onLoad={(event) => {
            setNaturalSize({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            });
          }}
          onError={onError}
        />
      </div>
      <span className="sr-only" aria-live="polite">
        {gt`${{ percent }}% zoom`}
      </span>
      {overlay || !naturalSize.width ? null : (
        // Fork: visible zoom controls, so zoom is not only a gesture or a key.
        <div className="absolute end-2 bottom-2 z-10 flex items-center gap-0.5 rounded-md bg-black/70 p-0.5">
          <Button
            type="button"
            aria-label={gt`Zoom out`}
            size="icon-xs"
            variant="overlay"
            disabled={zoom <= 1}
            onClick={() => changeZoom(zoom / 1.5)}
          >
            <MinusIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            aria-label={gt`Reset zoom`}
            size="xs"
            variant="overlay"
            onClick={() => changeZoom(1)}
          >
            <span className="min-w-8 tabular-nums">{gt`${{ percent }}%`}</span>
          </Button>
          <Button
            type="button"
            aria-label={gt`Zoom in`}
            size="icon-xs"
            variant="overlay"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => changeZoom(zoom * 1.5)}
          >
            <PlusIcon aria-hidden="true" />
          </Button>
        </div>
      )}
      {overlay && naturalSize.width ? (
        <ZoomableImageNaturalSize value={naturalSize}>{overlay}</ZoomableImageNaturalSize>
      ) : null}
    </div>
  );
}
