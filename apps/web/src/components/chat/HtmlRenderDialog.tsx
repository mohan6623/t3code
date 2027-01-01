import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  HTML_RENDER_COLUMN_WIDTH,
  htmlRenderFitHeight,
  type HtmlRenderReference,
} from "@t3tools/shared/htmlRender";
import { useGT } from "gt-react";
import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { textDirection } from "~/textDirection";

import { HtmlRenderDocument } from "../files/BrowserDocumentFrame";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { wheelZoomFactor } from "./ZoomableImage";

// Fork: the page zooms like a picture, around the pinch, at the layout it has at 100%.
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const CARD_PADDING = 16;

export function HtmlRenderDialog(props: {
  readonly onAskInSideChat?: ((text: string) => boolean) | undefined;
  readonly onCite?:
    | ((text: string, sourceAnchor?: AssistantCitationSourceAnchor) => boolean)
    | undefined;
  readonly src: string;
  readonly htmlRender: HtmlRenderReference;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly onComplete?: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { title } = props.htmlRender;
  const [zoom, setZoom] = useState(1);
  const { document } = useOwnerWindow();
  const [opener] = useState(() => document.activeElement);
  const popupRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Safari types at the text cursor, not at the focus, so a cursor left in the message box would
  // take the keys pressed here. It goes back on close, unless something else was selected since.
  const holdPopup = (popup: HTMLDivElement) => {
    popupRef.current = popup;
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    selection?.removeAllRanges();
    return () => {
      if (range && selection?.rangeCount === 0) selection.addRange(range);
    };
  };
  const [width, setWidth] = useState(HTML_RENDER_COLUMN_WIDTH);
  // A callback ref, since the popup can mount after this component's first commit.
  const measureBox = (box: HTMLDivElement) => {
    setWidth(box.clientWidth);
    return observeResize(box, ([entry]) => {
      // Rounded like clientWidth, so the two writes agree at fractional widths.
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
  };
  const [contentHeight, setContentHeight] = useState<number>();
  // The page keeps the card's width as its layout width; zoom scales that layout, so the
  // spot under a pinch stays under it, and the frame is as tall as the page so only the card scrolls.
  const height = htmlRenderFitHeight(props.htmlRender, width, contentHeight);
  const changeZoom = (next: number, point?: { readonly x: number; readonly y: number }) => {
    const card = cardRef.current;
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    if (!card || clamped === zoom) return;
    const bounds = card.getBoundingClientRect();
    const x = point
      ? Math.min(card.clientWidth, Math.max(0, point.x - bounds.left))
      : card.clientWidth / 2;
    const y = point
      ? Math.min(card.clientHeight, Math.max(0, point.y - bounds.top))
      : card.clientHeight / 2;
    const anchorX = (card.scrollLeft + x - CARD_PADDING) / zoom;
    const anchorY = (card.scrollTop + y - CARD_PADDING) / zoom;
    // The new size must be laid out before the scroll position can keep the anchor in place.
    flushSync(() => setZoom(clamped));
    card.scrollLeft = anchorX * clamped + CARD_PADDING - x;
    card.scrollTop = anchorY * clamped + CARD_PADDING - y;
  };
  const zoomWheel = (wheel: {
    readonly deltaY: number;
    readonly deltaMode: number;
    readonly clientX: number;
    readonly clientY: number;
  }) => {
    if (wheel.deltaY === 0) return;
    changeZoom(zoom * wheelZoomFactor(wheel, cardRef.current?.clientHeight ?? 0), {
      x: wheel.clientX,
      y: wheel.clientY,
    });
  };
  // A pinch beside the page must zoom it, not the app; React's onWheel is passive.
  const attachPinchZoom = (page: HTMLDivElement) => {
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      zoomWheel(event);
    };
    page.addEventListener("wheel", wheel, { passive: false });
    return () => page.removeEventListener("wheel", wheel);
  };
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (
          details.reason === "escape-key" &&
          (details.event.metaKey ||
            details.event.ctrlKey ||
            details.event.altKey ||
            details.event.shiftKey)
        ) {
          details.cancel();
          return;
        }
        props.onClose();
      }}
    >
      <DialogPopup
        variant="media"
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="row-start-1 h-full max-h-full w-full max-w-full"
        ref={holdPopup}
        initialFocus={popupRef}
      >
        <DialogTitle className="sr-only">{gt`Expanded ${{ title }} preview`}</DialogTitle>
        <div ref={attachPinchZoom} className="relative flex size-full min-h-0 flex-col">
          <Button
            aria-label={gt`Close`}
            size="icon-xs"
            variant="media-close"
            className="absolute end-3 top-3 z-20"
            onClick={props.onClose}
          >
            <XIcon />
          </Button>
          <div
            ref={cardRef}
            className="min-h-0 flex-1 overflow-auto overscroll-contain scrollbar-gutter-both rounded-lg bg-background p-4 shadow-2xl ring-1 ring-border/70"
          >
            <div ref={measureBox}>
              <div className="relative mx-auto" style={{ width, height, zoom }}>
                <HtmlRenderDocument
                  key={props.src}
                  frameRef={previewRef}
                  src={props.src}
                  title={title}
                  threadRef={props.threadRef}
                  className="block size-full outline-none"
                  awaitingHeight={contentHeight === undefined}
                  onContentHeight={(height) => {
                    setContentHeight(height);
                    // Focus given to a frame before its page arrives stays with the blank document
                    // the page replaces, so the popup holds it until the first height. A fast page
                    // sends that while focus is still where it was before the popup opened.
                    const active = document.activeElement;
                    if (
                      contentHeight === undefined &&
                      (active === popupRef.current || active === opener || active === document.body)
                    )
                      previewRef.current?.focus({ preventScroll: true });
                  }}
                  {...(props.onComplete ? { onComplete: props.onComplete } : {})}
                  onCite={props.onCite}
                  onAskInSideChat={props.onAskInSideChat}
                  onSelectionHandled={props.onClose}
                  onUnhandledEscape={props.onClose}
                  onZoomWheel={zoomWheel}
                />
              </div>
            </div>
          </div>
          <div className="mt-2 flex min-w-0 items-center justify-center gap-3 text-xs text-white/80">
            <span className="truncate" dir={textDirection(title)}>
              {title}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                aria-label={gt`Zoom out`}
                size="icon-sm"
                variant="overlay"
                disabled={zoom <= MIN_ZOOM}
                onClick={() => changeZoom(zoom - 0.25)}
              >
                <MinusIcon />
              </Button>
              <Button
                aria-label={gt`Reset zoom`}
                size="sm"
                variant="overlay"
                onClick={() => changeZoom(1)}
              >
                {Math.round(zoom * 100)}%
              </Button>
              <Button
                aria-label={gt`Zoom in`}
                size="icon-sm"
                variant="overlay"
                disabled={zoom >= MAX_ZOOM}
                onClick={() => changeZoom(zoom + 0.25)}
              >
                <PlusIcon />
              </Button>
            </div>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
