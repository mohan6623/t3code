import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ComponentProps } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { ComposerContextWindowContext } from "./composerContextWindow";

/**
 * Fork: the tray starts at the text card this ref is on, so the notices, the thread name and the
 * stash above the card keep their own shapes instead of joining one band.
 */
export function observeComposerTrayTop(card: HTMLElement | null): (() => void) | undefined {
  const shell = card?.closest<HTMLElement>('[data-slot="composer-shell"]');
  if (!card || !shell) return undefined;
  const measure = () => {
    const top = card.getBoundingClientRect().top - shell.getBoundingClientRect().top;
    shell.style.setProperty("--composer-tray-top", `${top}px`);
  };
  measure();
  const stopObserving = observeResize([shell, card], measure);
  return () => {
    stopObserving();
    shell.style.removeProperty("--composer-tray-top");
  };
}

// Fork: the redesign's tray. It holds the text card and the row under it, and draws its rim on
// top so the card's edge never covers it.
function Shell({
  contextStrip = false,
  className,
  ...props
}: ComponentProps<"div"> & { contextStrip?: boolean }) {
  return (
    <div
      data-slot="composer-shell"
      data-with-context={contextStrip || undefined}
      className={cn(
        "@container/composer-surface group/composer-surface relative isolate mx-auto w-full max-w-(--chat-content-max-width) rounded-2xl",
        "before:pointer-events-none before:absolute before:inset-x-0 before:top-(--composer-tray-top,0px) before:bottom-0 before:-z-1 before:rounded-2xl before:surface-composer-tray",
        "after:pointer-events-none after:absolute after:inset-x-0 after:top-(--composer-tray-top,0px) after:bottom-0 after:z-20 after:rounded-2xl after:border after:border-(--composer-tray-stroke)",
        "[--chat-composer-drawer-inset:1.375rem] [--chat-composer-glass-surface:var(--composer-tray-fill)] [--chat-composer-outline:var(--composer-tray-stroke)] [--glass-opacity:100%]",
        className,
      )}
      {...props}
    />
  );
}

function Host({
  className,
  contextWindow = null,
  ...props
}: ComponentProps<"div"> & {
  /** Fork: the composer's context meter reads it; see ComposerContextWindowContext. */
  contextWindow?: ContextWindowSnapshot | null;
}) {
  return (
    <ComposerContextWindowContext value={contextWindow}>
      <div
        data-slot="composer-host"
        className={cn("relative z-10 w-full rounded-[inherit]", className)}
        {...props}
      />
    </ComposerContextWindowContext>
  );
}

/** The text card, flush in the tray. */
function Main({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-chat-composer-main-surface="true"
      className={cn("group relative z-10 rounded-2xl surface-composer-card", className)}
      {...props}
    />
  );
}

/** The row under the card, on the tray's own fill. */
function ContextStrip({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-context-strip"
      className={cn(
        "composer-dock-scale group/composer-context relative flex min-h-8 w-full min-w-0 items-center gap-2 overflow-x-clip overflow-y-visible px-3 py-0.5 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

// Fork: the fork keeps its pre-3841 composer and dock; upstream's composer redesign (nightly 3841) changed this file.
// Keep the fork side here when syncing (see .github/workflows/fork-upstream-sync.yml).
export const ComposerSurface = { Shell, Host, Main, ContextStrip };
