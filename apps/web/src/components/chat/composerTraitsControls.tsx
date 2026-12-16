// Fork: the composer's own trait controls. They read client settings, so they stay out of
// `composerProviderState`, which the draft store imports: together they form an import cycle.
import type { ReactNode } from "react";

import type { ComposerControlSize } from "./ComposerControl";
import { resolveTraitsControlProps, type TraitsRenderInput } from "./composerProviderState";
import {
  ComposerEffortSliderPicker,
  ComposerFastToggle,
  ComposerTraitsSummary,
  ModelPickerTraitsPanel,
} from "./ModelPickerTraitsPanel";

/** The model picker's effort slider and trait chips, with `footerEnd` at the end of the chip row. */
export function renderProviderTraitsPanel(
  input: TraitsRenderInput,
  footerEnd: ReactNode,
): ReactNode {
  const props = resolveTraitsControlProps(input);
  return props ? <ModelPickerTraitsPanel {...props} footerEnd={footerEnd} /> : null;
}

/** Standalone ⚡ Fast button placed right after the model name in the composer. */
export function renderComposerFastToggle(
  input: TraitsRenderInput,
  options?: { size?: ComposerControlSize; disabled?: boolean },
): ReactNode {
  const props = resolveTraitsControlProps(input);
  if (!props) return null;
  return (
    <ComposerFastToggle
      {...props}
      {...(options?.size !== undefined ? { size: options.size } : {})}
      {...(options?.disabled !== undefined ? { disabled: options.disabled } : {})}
    />
  );
}

/** Fork: the effort the dock shows after the model name; null when the model has no traits. */
export function renderComposerTraitsSummary(input: TraitsRenderInput): ReactNode {
  const props = resolveTraitsControlProps(input);
  return props ? <ComposerTraitsSummary {...props} /> : null;
}

/** The composer's effort control. */
export function renderComposerTraitsPicker(input: TraitsRenderInput): ReactNode {
  const props = resolveTraitsControlProps(input);
  if (!props) return null;
  const { size, hidden, triggerClassName } = input;
  return (
    <ComposerEffortSliderPicker
      {...props}
      {...(size !== undefined ? { size } : {})}
      {...(hidden !== undefined ? { hidden } : {})}
      {...(triggerClassName !== undefined ? { triggerClassName } : {})}
      isComposerOwned
    />
  );
}
