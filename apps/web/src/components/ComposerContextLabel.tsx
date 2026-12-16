import type { ReactNode } from "react";

import { cn } from "../lib/utils";
import { THREAD_DETAILS_PANEL_LABEL_CLASS } from "./chat/threadDetailsPanelStyles";

export function ComposerContextLabel({
  children,
  displayMode = "toolbar",
  fold,
  narrow = false,
}: {
  children: ReactNode;
  displayMode?: "toolbar" | "panel";
  /** Fork: its own step in DOCK_FOLD_ORDER, before the other labels fold. */
  fold?: "workspace";
  /** Fork: a long name (the branch) caps at a short width in the dock and truncates. */
  narrow?: boolean;
}) {
  return (
    <span
      data-composer-label
      data-strip-fold={fold}
      className={cn(
        "min-w-0",
        displayMode === "panel"
          ? "flex-1 overflow-x-clip overflow-y-visible text-left"
          : cn(
              narrow ? "max-w-28" : "max-w-[240px]",
              "group-data-[compact]/composer-context:max-w-0",
            ),
        fold === "workspace" && "group-data-[fold-workspace]/composer-context:max-w-0",
      )}
    >
      <span
        data-composer-label-motion
        className={cn(
          "block w-full min-w-0 truncate",
          THREAD_DETAILS_PANEL_LABEL_CLASS,
          displayMode === "toolbar" && (narrow ? "max-w-28" : "max-w-[240px]"),
          displayMode === "toolbar" &&
            "transition-opacity duration-180 ease-drawer group-data-[compact]/composer-context:opacity-0 motion-reduce:transition-none",
          fold === "workspace" && "group-data-[fold-workspace]/composer-context:opacity-0",
        )}
      >
        {children}
      </span>
    </span>
  );
}
