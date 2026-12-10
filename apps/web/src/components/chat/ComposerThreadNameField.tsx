import { useGT } from "gt-react";
import { PencilLineIcon } from "lucide-react";
import { memo, useRef } from "react";

import { Input } from "../ui/input";
import { ComposerBanner } from "./ComposerBanner";

/**
 * Strip attached above a new thread's composer that names the thread before
 * its first send. A typed name replaces the generated title. Empty keeps the
 * generated one.
 */
export const ComposerThreadNameField = memo(function ComposerThreadNameField(props: {
  name: string;
  onNameChange: (name: string) => void;
  onSubmit: () => void;
}) {
  const gt = useGT();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root data-composer-thread-name="true">
        <ComposerBanner.Row>
          <ComposerBanner.Icon>
            <PencilLineIcon />
          </ComposerBanner.Icon>
          <ComposerBanner.Content>
            <Input
              ref={inputRef}
              unstyled
              nativeInput
              size="compact"
              className="-ms-2.5 min-w-0 flex-1"
              aria-label={gt`Thread name`}
              placeholder={gt`Thread name (optional)`}
              value={props.name}
              onChange={(event) => props.onNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229)
                  return;
                event.preventDefault();
                props.onSubmit();
              }}
            />
          </ComposerBanner.Content>
          {props.name ? (
            <ComposerBanner.Actions>
              <ComposerBanner.Dismiss
                aria-label={gt`Clear thread name`}
                onClick={() => {
                  props.onNameChange("");
                  inputRef.current?.focus();
                }}
              />
            </ComposerBanner.Actions>
          ) : null}
        </ComposerBanner.Row>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
});
