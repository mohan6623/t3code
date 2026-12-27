import { T, useGT } from "gt-react";
import { ChevronDownIcon, PaperclipIcon } from "lucide-react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function WorkspaceFileDropOverlay() {
  return (
    <div
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-primary/[0.035]"
      data-chat-workspace-drop-overlay="true"
    >
      <div
        role="status"
        className="flex items-center gap-2 rounded-full border border-primary/25 bg-background/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-lg"
      >
        <PaperclipIcon className="size-4 text-primary" aria-hidden="true" />
        <T>Drop files to attach</T>
      </div>
    </div>
  );
}

/**
 * Sits `bottom` pixels up, clear of the composer and its attached banners. The summary names
 * what waits at the end of the timeline, which is out of view while it shows.
 */
export function ScrollToEndButton(props: {
  readonly bottom: number;
  readonly summary: string | null;
  readonly onScrollToEnd: () => void;
}) {
  const gt = useGT();
  const label = gt`Scroll to end`;
  return (
    <div
      className="chat-scroll-to-bottom pointer-events-none absolute z-30 flex select-none justify-center py-1.5"
      style={{ bottom: props.bottom }}
    >
      <SharedTooltipTrigger
        render={
          <Button
            data-scroll-to-end="true"
            onPointerDown={(event) => event.preventDefault()}
            onClick={props.onScrollToEnd}
            className="pointer-events-auto"
            size="icon-sm-pill"
            variant="glass"
            aria-label={label}
          />
        }
        label={
          props.summary === null ? (
            label
          ) : (
            <span>
              {label}
              <span className="text-muted-foreground">
                <span aria-hidden="true"> · </span>
                {props.summary}
              </span>
            </span>
          )
        }
      >
        <ChevronDownIcon className="size-4" aria-hidden="true" />
      </SharedTooltipTrigger>
    </div>
  );
}
