import { useEffect, useRef, useState } from "react";

import { useOwnerWindow } from "~/lib/ownerWindow";

/**
 * Fork: full screen for the media viewer. `window` fills the app window and `screen` means the
 * browser also gave the page the whole screen; a refused or missing Fullscreen API stays at `window`.
 */
export function useViewerFullScreen() {
  const ownerDocument = useOwnerWindow().document;
  const [mode, setMode] = useState<"off" | "window" | "screen">("off");
  const wantedRef = useRef(false);

  const release = () => {
    wantedRef.current = false;
    if (ownerDocument.fullscreenElement === ownerDocument.documentElement) {
      void ownerDocument.exitFullscreen().catch(() => {});
    }
  };
  const exit = () => {
    release();
    setMode("off");
  };
  const enter = () => {
    wantedRef.current = true;
    setMode("window");
    // The whole page, not the viewer: menus, tooltips and toasts render outside the viewer.
    const root = ownerDocument.documentElement;
    if (!ownerDocument.fullscreenEnabled) return;
    void root.requestFullscreen({ navigationUI: "hide" }).then(
      () => {
        // Closed or left again before the browser answered.
        if (!wantedRef.current) release();
      },
      () => {},
    );
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the browser leaves fullscreen on its own Escape without a keydown, and an unmounted viewer must give the screen back
  useEffect(() => {
    const onChange = () => {
      if (!wantedRef.current) return;
      if (ownerDocument.fullscreenElement !== null) {
        setMode("screen");
        return;
      }
      wantedRef.current = false;
      setMode("off");
    };
    ownerDocument.addEventListener("fullscreenchange", onChange);
    return () => {
      ownerDocument.removeEventListener("fullscreenchange", onChange);
      if (!wantedRef.current) return;
      wantedRef.current = false;
      if (ownerDocument.fullscreenElement === ownerDocument.documentElement) {
        void ownerDocument.exitFullscreen().catch(() => {});
      }
    };
  }, [ownerDocument]);

  return { mode, toggle: () => (mode === "off" ? enter() : exit()), exit };
}
