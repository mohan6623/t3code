import { KEY_DOWN_METHOD, ZOOM_WHEEL_METHOD } from "./protocol.ts";

if (window.parent !== window) {
  window.addEventListener(
    "keydown",
    (event) => {
      if (
        !event.isTrusted ||
        event.key !== "Escape" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.repeat ||
        document.fullscreenElement ||
        document.querySelector(":modal")
      )
        return;
      // Register during capture to run after the page's existing bubble listeners.
      const forward = (bubbled) => {
        if (bubbled !== event || event.defaultPrevented || event.cancelBubble) return;
        window.parent.postMessage(
          {
            jsonrpc: "2.0",
            method: KEY_DOWN_METHOD,
            params: { key: event.key, code: event.code },
          },
          "*",
        );
      };
      window.addEventListener("keydown", forward);
      setTimeout(() => window.removeEventListener("keydown", forward));
    },
    true,
  );
  // A pinch is a ctrlKey wheel; one the page did not take zooms the viewer, not the frame.
  window.addEventListener(
    "wheel",
    (event) => {
      if (!event.isTrusted || !event.ctrlKey || event.defaultPrevented) return;
      event.preventDefault();
      window.parent.postMessage(
        {
          jsonrpc: "2.0",
          method: ZOOM_WHEEL_METHOD,
          params: {
            deltaY: event.deltaY,
            deltaMode: event.deltaMode,
            x: event.clientX,
            y: event.clientY,
            width: window.innerWidth,
          },
        },
        "*",
      );
    },
    { passive: false },
  );
}
