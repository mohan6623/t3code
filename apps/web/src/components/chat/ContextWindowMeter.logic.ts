// Fork: upstream removed the composer's context circle; the fork keeps it and these helpers.
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ContextBreakdown } from "@t3tools/contracts/providerRuntime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { getDisplayModelName, type ModelEsque } from "./providerIconUtils";

export function providerSupportsManualCompaction(
  provider: ProviderInstanceEntry | null | undefined,
): boolean {
  return provider?.snapshot.slashCommands.some((command) => command.name === "compact") ?? false;
}

export function resolveContextWindowModelDisplayName(
  selection: ModelSelection | null | undefined,
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<ModelEsque>>,
): string | null {
  if (!selection) {
    return null;
  }

  const selectedModel = modelOptionsByInstance
    .get(selection.instanceId)
    ?.find((model) => model.slug === selection.model);

  return selectedModel ? getDisplayModelName(selectedModel) : selection.model;
}

export function threadShellHasStarted(
  shell:
    | Pick<EnvironmentThreadShell, "latestRun" | "latestUserMessageAt" | "runtime">
    | null
    | undefined,
): boolean {
  return Boolean(
    shell &&
    (shell.latestRun !== null || shell.latestUserMessageAt !== null || shell.runtime !== null),
  );
}

export function shouldReserveContextWindowMeter(input: {
  readonly meterEnabled: boolean;
  readonly detailLoading: boolean;
  readonly threadStarted: boolean;
  readonly providerReportsContextWindow: boolean | null;
}): boolean {
  return (
    input.meterEnabled &&
    input.detailLoading &&
    input.threadStarted &&
    input.providerReportsContextWindow !== false
  );
}

export function formatContextWindowCost(cost: {
  readonly amount: number;
  readonly currency: string;
}): string {
  const fractionDigits = Math.abs(cost.amount) > 0 && Math.abs(cost.amount) < 0.01 ? 4 : 2;
  return `${cost.currency} ${cost.amount.toFixed(fractionDigits)}`;
}

export type ContextWindowSegmentKind = "cached" | "input" | "output" | "reasoning" | "other";

/**
 * Fork: the used context split into cached input, new input, output and reasoning, in that order,
 * after the redesign's ContextWindowSegments. Cache and reasoning are subsets of input and output,
 * each is capped at what is left of the used tokens, and whatever no count covers is "other".
 * Zero-token parts are left out; a snapshot with no counts is one "other" part.
 */
export function contextWindowSegments(usage: {
  readonly usedTokens: number;
  readonly inputTokens?: number | null | undefined;
  readonly cachedInputTokens?: number | null | undefined;
  readonly outputTokens?: number | null | undefined;
  readonly reasoningOutputTokens?: number | null | undefined;
}): ReadonlyArray<{ readonly kind: ContextWindowSegmentKind; readonly tokens: number }> {
  const input = usage.inputTokens ?? usage.cachedInputTokens ?? 0;
  const cached = Math.min(input, usage.cachedInputTokens ?? 0);
  const output = usage.outputTokens ?? usage.reasoningOutputTokens ?? 0;
  const reasoning = Math.min(output, usage.reasoningOutputTokens ?? 0);
  const reported = [
    { kind: "cached", tokens: cached },
    { kind: "input", tokens: input - cached },
    { kind: "output", tokens: output - reasoning },
    { kind: "reasoning", tokens: reasoning },
  ] as const;
  let remaining = Math.max(0, usage.usedTokens);
  const segments: Array<{ kind: ContextWindowSegmentKind; tokens: number }> = [];
  for (const segment of reported) {
    const tokens = Math.max(0, Math.min(remaining, segment.tokens));
    remaining -= tokens;
    if (tokens > 0) segments.push({ kind: segment.kind, tokens });
  }
  if (remaining > 0) segments.push({ kind: "other", tokens: remaining });
  return segments;
}

export type ContextCategory = keyof ContextBreakdown | "conversation";

const CONTEXT_CATEGORIES = [
  "systemPrompt",
  "tools",
  "mcp",
  "rules",
  "skills",
  "subagents",
] as const satisfies ReadonlyArray<ContextCategory>;

/**
 * Fork: what fills the used context, in a fixed order, or null when the harness does not say. The
 * conversation is whatever the fixed parts leave, so the rows always add up to the used tokens.
 */
export function contextCategories(usage: {
  readonly usedTokens: number;
  readonly breakdown?: ContextBreakdown | null | undefined;
}): ReadonlyArray<{ readonly kind: ContextCategory; readonly tokens: number }> | null {
  const { breakdown } = usage;
  if (breakdown == null) return null;
  let remaining = Math.max(0, usage.usedTokens);
  const rows: Array<{ kind: ContextCategory; tokens: number }> = [];
  for (const kind of CONTEXT_CATEGORIES) {
    const tokens = Math.min(remaining, breakdown[kind] ?? 0);
    remaining -= tokens;
    if (tokens > 0) rows.push({ kind, tokens });
  }
  if (rows.length === 0) return null;
  if (remaining > 0) rows.push({ kind: "conversation", tokens: remaining });
  return rows;
}
