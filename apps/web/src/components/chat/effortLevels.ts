// Fork: effort levels hidden from the composer's slider. One list covers every model, as in Codex.
import {
  isReasoningSelect,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { ServerProviderModel } from "@t3tools/contracts/server";

export interface EffortLevel {
  readonly id: string;
  readonly label: string;
}

/** Weakest first. Providers list their levels in different orders, and unknown ones go last. */
const LEVEL_ORDER = [
  "auto",
  "default",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent",
];

function levelRank(id: string) {
  const rank = LEVEL_ORDER.indexOf(id.toLowerCase());
  return rank < 0 ? LEVEL_ORDER.length : rank;
}

/** Providers write "Extra High" and "persistent"; the composer has room for neither, nor a mix of cases. */
export function effortLevelLabel(level: EffortLevel) {
  if (level.id.toLowerCase() === "xhigh") return "xHigh";
  return level.label.charAt(0).toUpperCase() + level.label.slice(1);
}

/** `descriptor` with its effort levels under their composer names. Other traits pass through. */
export function withShortEffortLabels(
  descriptor: ProviderOptionDescriptor,
): ProviderOptionDescriptor {
  if (descriptor.type !== "select" || !isReasoningSelect(descriptor)) return descriptor;
  return {
    ...descriptor,
    options: descriptor.options.map((option) => ({ ...option, label: effortLevelLabel(option) })),
  };
}

/** Every level `models` offer, once each, weakest first. */
export function collectEffortLevels(
  models: Iterable<Pick<ServerProviderModel, "capabilities">>,
): ReadonlyArray<EffortLevel> {
  const levels = new Map<string, EffortLevel>();
  for (const model of models) {
    const descriptor = model.capabilities?.optionDescriptors?.find(isReasoningSelect);
    if (!descriptor) continue;
    for (const { id, label } of selectableProviderOptionChoices(descriptor)) {
      if (!levels.has(id)) levels.set(id, { id, label });
    }
  }
  return [...levels.values()].toSorted((left, right) => levelRank(left.id) - levelRank(right.id));
}

/**
 * The levels to offer. The level in use always stays, and a model left with fewer than two
 * shows all of its levels, so its effort can still change.
 */
export function visibleEffortChoices<Choice extends { readonly id: string }>(
  choices: ReadonlyArray<Choice>,
  hiddenLevels: ReadonlyArray<string>,
  currentId?: string | null,
): ReadonlyArray<Choice> {
  if (hiddenLevels.length === 0) return choices;
  const shown = choices.filter((choice) => !hiddenLevels.includes(choice.id));
  if (shown.length < 2) return choices;
  return choices.filter((choice) => choice.id === currentId || !hiddenLevels.includes(choice.id));
}
