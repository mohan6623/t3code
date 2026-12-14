import { useState } from "react";

function createTrigger() {
  let element: HTMLElement | null = null;
  return {
    attach: (next: HTMLElement | null) => {
      element = next;
    },
    /** Measures once, on first use, then again only if the window changes size. */
    createAnchor: () => {
      let held: { rect: DOMRect; viewport: string } | null = null;
      return {
        getBoundingClientRect: () => {
          const viewport = `${window.innerWidth}x${window.innerHeight}`;
          if (held?.viewport !== viewport) {
            if (!element) return new DOMRect();
            held = { rect: element.getBoundingClientRect(), viewport };
          }
          return held.rect;
        },
      };
    },
  };
}

/**
 * Fork: pins a popup to where its trigger was when it opened. Picking a value in the popup can
 * resize the trigger or its neighbours, and an anchor that follows them shifts the popup under
 * the pointer.
 */
export function useStillAnchor(open: boolean) {
  const [trigger] = useState(createTrigger);
  const [held, setHeld] = useState(() => ({ open, anchor: trigger.createAnchor() }));
  if (held.open !== open) {
    // A closing popup keeps its place, so only an opening one measures again.
    setHeld({ open, anchor: open ? trigger.createAnchor() : held.anchor });
  }
  return { triggerRef: trigger.attach, anchor: held.anchor };
}
