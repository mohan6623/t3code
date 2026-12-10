import { useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { ThreadDetailsControl } from "./chat/ThreadDetailsControl";

// Fork: Cancel for a running PR action, at the end of the git row's progress.
export function GitActionCancelButton({
  cancelling,
  onCancel,
}: {
  cancelling: boolean;
  onCancel: () => void;
}) {
  const gt = useGT();
  const label = cancelling ? gt`Cancelling...` : gt`Cancel`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ThreadDetailsControl
            part="icon"
            aria-label={label}
            disabled={cancelling}
            onClick={onCancel}
          />
        }
      >
        <XIcon aria-hidden="true" />
      </TooltipTrigger>
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}
