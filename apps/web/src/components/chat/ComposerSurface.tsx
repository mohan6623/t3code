import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";
import { ComposerContextWindowContext } from "./composerContextWindow";

// Fork: the redesign's tray. It holds the attached banners, the text card and the row under
// it, and draws its rim on top so the card's edge never covers it.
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
        "@container/composer-surface group/composer-surface relative isolate mx-auto w-full max-w-(--chat-content-max-width) rounded-2xl surface-composer-tray",
        "after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:border after:border-(--composer-tray-stroke)",
        "[--chat-composer-drawer-inset:0px] [--chat-composer-glass-surface:var(--composer-tray-fill)] [--chat-composer-outline:var(--composer-tray-stroke)] [--glass-opacity:100%]",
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
        "composer-dock-scale group/composer-context relative flex min-h-8 w-full min-w-0 items-center gap-2 overflow-x-clip overflow-y-visible ps-1.5 pe-2.5 py-0.5 text-xs text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

// Fork: the fork keeps its pre-3841 composer and dock; upstream's composer redesign (nightly 3841) changed this file.
// Keep the fork side here when syncing (see .github/workflows/fork-upstream-sync.yml).
export const ComposerSurface = { Shell, Host, Main, ContextStrip };
