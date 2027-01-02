import { useGT } from "gt-react";
import { MinusIcon, PlusIcon, ScanIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type Ref,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal, flushSync } from "react-dom";

import { observeResize } from "~/lib/observeResize";
import { AttachmentImage } from "../media/AttachmentImage";
import { Button } from "../ui/button";
import { cancelDetachedImage } from "../media/cancelDetachedImage";
import { isPressMove } from "~/lib/pressPointer";

const MAX_ZOOM = 8;
// Fork: a small image grows toward the viewer's size, but not until its pixels are all you see.
const MAX_FIT_ENLARGEMENT = 3;

/** Fork: one wheel step's zoom, as a pinch (a ctrlKey wheel) or Ctrl+scroll reports it. */
export function wheelZoomFactor(
  event: Pick<WheelEvent, "deltaY" | "deltaMode">,
  pageHeight: number,
) {
  const delta =
    event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1);
  return Math.exp(-delta * 0.01);
}

/** The shown image's natural size, for an overlay drawn in its pixel space. */
export const ZoomableImageNaturalSize = createContext({ width: 0, height: 0 });

export interface ZoomableImageHandle {
  rememberPan: () => void;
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
  controlsContainer,
  onGesture,
  ref,
}: {
  src: string;
  name: string;
  mimeType?: string | undefined;
  onError: () => void;
  /** Covers the image at its fitted size; zoom and pan are off while it is shown. */
  overlay?: ReactNode;
  /** Fork: where the zoom controls render; the viewer's toolbar, so they never cover the image. */
  controlsContainer?: HTMLElement | null;
  /** Fork: a zoom or a pan, so the viewer can hand the image its toolbar's room. */
  onGesture?: () => void;
  ref?: Ref<ZoomableImageHandle>;
}) {
  const gt = useGT();
  const viewportRef = useRef<HTMLDivElement>(null);
  const savedPan = useRef<ScrollToOptions | null>(null);
  const [mounted, setMounted] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  // Fork: the image fits the box it is in, whatever the window around that box shows.
  const [viewerSize, setViewerSize] = useState({ width: 0, height: 0 });
  const measureViewer = (viewer: HTMLDivElement) => {
    const update = (width: number, height: number) =>
      // An unchanged size keeps its identity: a new one resets the zoom.
      setViewerSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    update(viewer.clientWidth, viewer.clientHeight);
    return observeResize(viewer, ([entry]) => {
      // Rounded like clientWidth, so the two writes agree at fractional sizes.
      if (entry) update(Math.round(entry.contentRect.width), Math.round(entry.contentRect.height));
    });
  };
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
    pointerType: string;
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  // In narrow windows the drawing toolbar wraps, so move the image down below it; in short ones
  // give up some of that room instead of shrinking the image to nothing.
  const toolbarSpace = overlay && viewerSize.width < 768 ? 128 : 0;
  const availableHeight = viewerSize.height - toolbarSpace;
  const toolbarOffset = Math.min(toolbarSpace, Math.max(0, 100 - availableHeight));
  const maxHeight = Math.max(1, availableHeight + toolbarOffset);
  const maxWidth = Math.max(1, viewerSize.width);
  // A vector scales without loss, and an SVG without width and height reports a tiny default size.
  const fit = Math.min(
    mimeType === "image/svg+xml" ? Infinity : MAX_FIT_ENLARGEMENT,
    maxWidth / (naturalSize.width || 1),
    maxHeight / (naturalSize.height || 1),
  );
  const width = naturalSize.width * fit * zoom;
  const height = naturalSize.height * fit * zoom;
  // Fork: a full-page screenshot fits at a fraction of its size; it still zooms until it is readable.
  const maxZoom = Math.max(MAX_ZOOM, 2 / fit);

  const changeZoom = (next: number, point?: { x: number; y: number }) => {
    const viewport = viewportRef.current;
    const clamped = Math.min(maxZoom, Math.max(1, next));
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
    onGesture?.();
    const resized = viewport.getBoundingClientRect();
    viewport.scrollLeft = anchorX * clamped - (clientX - resized.left);
    viewport.scrollTop = anchorY * clamped - (clientY - resized.top);
  };

  useImperativeHandle(
    ref,
    () => ({
      rememberPan() {
        const viewport = viewportRef.current;
        if (viewport && zoom > 1) {
          savedPan.current = { left: viewport.scrollLeft, top: viewport.scrollTop };
        }
      },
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
    [zoom, maxZoom, overlay],
  );

  const percent = Math.round(zoom * 100);
  const attachViewport = (viewport: HTMLDivElement) => {
    viewportRef.current = viewport;
    setMounted(true);
    // Drawing temporarily fits the image, which resets both scroll offsets.
    if (!overlay && savedPan.current) {
      viewport.scrollTo(savedPan.current);
      savedPan.current = null;
    }
    return () => {
      viewportRef.current = null;
    };
  };
  const controls = (
    // Fork: visible zoom controls, so zoom is not only a gesture or a key.
    <>
      <Button
        type="button"
        aria-label={gt`Zoom out`}
        size="icon"
        variant="ghost-muted"
        disabled={zoom <= 1}
        onClick={() => changeZoom(zoom / 1.5)}
      >
        <MinusIcon aria-hidden="true" />
      </Button>
      <span className="min-w-10 text-center text-xs text-muted-foreground tabular-nums max-sm:hidden">
        {gt`${{ percent }}%`}
      </span>
      <Button
        type="button"
        aria-label={gt`Zoom in`}
        size="icon"
        variant="ghost-muted"
        disabled={zoom >= maxZoom}
        onClick={() => changeZoom(zoom * 1.5)}
      >
        <PlusIcon aria-hidden="true" />
      </Button>
      <Button
        type="button"
        aria-label={gt`Fit image`}
        size="icon"
        variant="ghost-muted"
        disabled={zoom <= 1}
        onClick={() => changeZoom(1)}
      >
        <ScanIcon aria-hidden="true" />
      </Button>
    </>
  );
  return (
    // Only the image takes the pointer, so a press beside it still reaches the viewer.
    <div
      ref={measureViewer}
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <div
        className="pointer-events-auto relative min-w-0"
        style={{ marginTop: toolbarSpace - toolbarOffset }}
      >
        <div
          ref={attachViewport}
          role="region"
          aria-label={gt`${{ name }}, zoomable image`}
          aria-description={gt`Click to zoom in or return to fit. Pinch or Ctrl+scroll to zoom, scroll or drag to pan. Use Enter to toggle zoom, plus or minus to zoom, and 0 to fit.`}
          tabIndex={0}
          className="overflow-auto overscroll-contain bg-background outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring"
          style={{
            width: width || undefined,
            height: height || undefined,
            maxWidth,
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
              pointerType: event.pointerType,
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
            if (!drag || !isPressMove(drag, event)) return;
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) {
              suppressClickRef.current = true;
              onGesture?.();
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
            style={naturalSize.width ? { width, height } : { maxWidth, maxHeight }}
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
        {controlsContainer && !overlay && naturalSize.width
          ? createPortal(controls, controlsContainer)
          : null}
        {overlay && naturalSize.width ? (
          <ZoomableImageNaturalSize value={naturalSize}>{overlay}</ZoomableImageNaturalSize>
        ) : null}
      </div>
    </div>
  );
}
