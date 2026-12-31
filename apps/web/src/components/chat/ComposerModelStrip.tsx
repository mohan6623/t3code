import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useLabelsOverflow } from "../BranchToolbar";
import { contextStripFoldAttributes } from "../BranchToolbar.logic";
import { ComposerSurface } from "./ComposerSurface";

/**
 * Fork: the strip below the composer that hosts the model controls when the context strip is off.
 * Its fold level lives here, so a fold re-renders this strip, not the whole chat view.
 */
export function ComposerModelStrip({
  shown,
  attachControlsHost,
  children,
}: {
  readonly shown: boolean;
  readonly attachControlsHost: (element: HTMLDivElement | null) => void;
  readonly children: ReactNode;
}) {
  const [attach, foldLevel] = useLabelsOverflow();
  return (
    <ComposerSurface.ContextStrip
      ref={attach}
      {...contextStripFoldAttributes(foldLevel)}
      data-composer-model-strip="true"
      data-composer-model-strip-static="true"
      aria-hidden={shown ? undefined : true}
      inert={shown ? undefined : true}
      className={cn(!shown && "pointer-events-none invisible absolute inset-x-0 top-full")}
    >
      {/* Fork: the machine and usage on the left and the model controls on the right, as in the Git strip. */}
      {children}
      <div
        ref={attachControlsHost}
        data-chat-resting-composer-controls-host="true"
        className="flex min-w-0 flex-1 justify-end"
      />
    </ComposerSurface.ContextStrip>
  );
}
