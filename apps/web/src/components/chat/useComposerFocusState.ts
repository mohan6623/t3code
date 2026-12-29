import { useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";

// Fork: upstream deleted this hook in its composer redesign; the fork keeps it for collapse on scroll.
export function useComposerFocusState() {
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const [isComposerScrollCollapsed, setIsComposerScrollCollapsedState] = useState(false);
  // Timeline scroll handlers ask for the same value on every wheel and scroll
  // event. React still runs the composer for a repeated value, so drop repeats.
  const scrollCollapseRequestedRef = useRef(false);
  const setIsComposerScrollCollapsed = (collapsed: boolean) => {
    if (scrollCollapseRequestedRef.current === collapsed) return;
    scrollCollapseRequestedRef.current = collapsed;
    setIsComposerScrollCollapsedState(collapsed);
  };

  // A quote taken from the timeline opens its comment card there. Saving the comment edits the
  // prompt and hands focus back to it; neither is the user turning to the composer, so a resting
  // composer stays resting until the next press or key outside that card.
  const releaseRestHoldRef = useRef<(() => void) | null>(null);
  const releaseRestHold = useStableCallback(() => releaseRestHoldRef.current?.());
  const holdRestWhileQuoting = (ownerDocument: Document) => {
    if (releaseRestHoldRef.current) return;
    const onUserInput = (event: Event) => {
      const target = event.target;
      if (isElementOfAnyWindow(target) && target.closest("[data-citation-comment-popup]")) return;
      release();
    };
    const release = () => {
      ownerDocument.removeEventListener("pointerdown", onUserInput, true);
      ownerDocument.removeEventListener("keydown", onUserInput, true);
      releaseRestHoldRef.current = null;
    };
    ownerDocument.addEventListener("pointerdown", onUserInput, true);
    ownerDocument.addEventListener("keydown", onUserInput, true);
    releaseRestHoldRef.current = release;
  };
  const isRestHeld = () => releaseRestHoldRef.current !== null;

  return {
    isComposerFocused,
    setIsComposerFocused,
    isComposerScrollCollapsed,
    setIsComposerScrollCollapsed,
    holdRestWhileQuoting,
    releaseRestHold,
    isRestHeld,
  };
}
