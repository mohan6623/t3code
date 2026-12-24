import { Button } from "../ui/button";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import {
  contextCategories,
  contextWindowSegments,
  formatContextWindowCost,
  type ContextCategory,
  type ContextWindowSegmentKind,
} from "./ContextWindowMeter.logic";
import { Minimize2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { composerFloatingLayerProps } from "./composerEventScope";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "~/lib/utils";

/**
 * Fork: each token kind's own solid shade, after the redesign's ContextWindowSegments. Neighbours
 * differ by at least 20 points so they stay apart in both themes; "other" follows reasoning, the
 * lightest, so it takes the darkest shade.
 */
const CONTEXT_SEGMENT_CLASS: Record<ContextWindowSegmentKind, string> = {
  cached: "bg-black/85 dark:bg-white/85",
  input: "bg-black/60 dark:bg-white/60",
  output: "bg-black/40 dark:bg-white/40",
  reasoning: "bg-black/22 dark:bg-white/24",
  other: "bg-black/85 dark:bg-white/85",
};

/** Fork: each category keeps its colour, whatever else is present. */
const CONTEXT_CATEGORY_CLASS: Record<ContextCategory, string> = {
  systemPrompt: "bg-context-system-prompt",
  tools: "bg-context-tools",
  mcp: "bg-context-mcp",
  rules: "bg-context-rules",
  skills: "bg-context-skills",
  subagents: "bg-context-subagents",
  conversation: "bg-context-conversation",
};

/** Fork: the used context by category, with each one's share of the limit. Null without a report. */
export function useContextCategoryRows(usage: ContextWindowSnapshot) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const categories = contextCategories(usage);
  if (categories === null) return null;
  const labels: Record<ContextCategory, string> = {
    systemPrompt: gt`System prompt`,
    tools: gt`Built-in tools`,
    mcp: gt`MCP tools`,
    rules: gt`Rules and memory`,
    skills: gt`Skills`,
    subagents: gt`Subagents`,
    conversation: gt`Conversation`,
  };
  return categories.map(({ kind, tokens }) => ({
    kind,
    label: labels[kind],
    weight: tokens,
    tokens: formatContextWindowTokens(tokens, locale),
    share: usage.limitTokens ? formatPercentage((tokens / usage.limitTokens) * 100) : null,
  }));
}

/** Fork: a bar of the used context by category over the list that names each colour. */
export function ContextCategoryList({
  rows,
}: {
  rows: NonNullable<ReturnType<typeof useContextCategoryRows>>;
}) {
  return (
    <span
      data-context-categories
      className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-2 gap-y-0.5 tabular-nums"
    >
      <span
        aria-hidden
        className="col-span-4 mb-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full forced-colors:hidden"
      >
        {rows.map((row) => (
          <span
            key={row.kind}
            className={cn("h-full min-w-0.5 basis-0", CONTEXT_CATEGORY_CLASS[row.kind])}
            style={{ flexGrow: row.weight }}
          />
        ))}
      </span>
      {rows.map((row) => (
        <span key={row.kind} className="col-span-4 grid grid-cols-subgrid items-center">
          <span aria-hidden className={cn("size-2 rounded-xs", CONTEXT_CATEGORY_CLASS[row.kind])} />
          <span className="text-muted-foreground">{row.label}</span>
          <span className="ms-4 text-end text-foreground">{row.tokens}</span>
          <span className="text-end text-muted-foreground">{row.share}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * Fork: the details card's context bar: a thin rounded track whose fill shows each token kind as
 * its own segment, split by hairline gaps. Decorative; its row announces the values.
 */
export function ContextWindowBar({ usage }: { usage: ContextWindowSnapshot }) {
  const used = Math.max(0, Math.min(100, usage.usedPercentage ?? 0));
  return (
    <span
      aria-hidden
      data-context-window-bar
      className="block h-1 min-w-0 overflow-hidden rounded-full bg-black/10 dark:bg-white/6 forced-colors:outline"
    >
      <span
        // A sliver of use still shows as a dot.
        className={cn("flex h-full gap-px overflow-hidden rounded-full", used > 0 && "min-w-1")}
        style={{ width: `${used}%` }}
      >
        {contextWindowSegments(usage).map((segment) => (
          <span
            key={segment.kind}
            data-context-segment={segment.kind}
            className={cn("h-full min-w-0.5 basis-0", CONTEXT_SEGMENT_CLASS[segment.kind])}
            style={{ flexGrow: segment.tokens }}
          />
        ))}
      </span>
    </span>
  );
}

function formatPercentage(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  if (value < 10) {
    return `${value.toFixed(1).replace(/\.0$/, "")}%`;
  }
  return `${Math.round(value)}%`;
}

export function ContextWindowMeter(props: {
  usage: ContextWindowSnapshot;
  modelDisplayName?: string | null;
  onCompact?: (() => void) | undefined;
  compactDisabled?: boolean | undefined;
  compactDisabledReason?: string | null | undefined;
}) {
  const { usage, modelDisplayName, onCompact, compactDisabled, compactDisabledReason } = props;
  const formattingLocale = useFormattingLocale();
  const gt = useGT();
  const categoryRows = useContextCategoryRows(usage);
  const usedPercentage = formatPercentage(usage.usedPercentage);
  const normalizedPercentage = Math.max(0, Math.min(100, usage.usedPercentage ?? 0));
  const radius = 9.75;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - normalizedPercentage / 100);
  const totalProcessedTokens = usage.totalProcessedTokens ?? null;
  const showTotalProcessed = totalProcessedTokens !== null && totalProcessedTokens > 0;
  const isOverloaded = normalizedPercentage > 90;
  // Fork: a lower auto-compact setting is where context ends; the model's window is shown beside it.
  const modelWindowTokens = usage.maxTokens ?? null;
  const compactsBeforeWindow =
    usage.limitTokens !== null &&
    modelWindowTokens !== null &&
    usage.limitTokens < modelWindowTokens;
  const usageColor = isOverloaded
    ? "var(--color-error)"
    : "color-mix(in oklab, var(--color-muted-foreground) 72%, transparent)";

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={onCompact ? 150 : 0}
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            className="size-6"
            aria-label={
              usage.limitTokens !== null && usedPercentage
                ? gt`Context window ${{ percent: usedPercentage }} used`
                : gt`Context window ${{ tokens: formatContextWindowTokens(usage.usedTokens, formattingLocale) }} tokens used`
            }
          >
            <span className="relative flex size-4 items-center justify-center">
              <svg
                viewBox="0 0 24 24"
                className="-rotate-90 absolute inset-0 size-full transform-gpu mx-0!"
                aria-hidden="true"
              >
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  className="stroke-muted-foreground/24"
                  strokeWidth="3"
                />
                <circle
                  cx="12"
                  cy="12"
                  r={radius}
                  fill="none"
                  stroke={usageColor}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-500 ease-out motion-reduce:transition-none"
                />
              </svg>
            </span>
          </Button>
        }
      />
      <PopoverPopup
        {...composerFloatingLayerProps}
        tooltipStyle
        side="top"
        align="end"
        padding="none"
        width="sm"
        className="text-left whitespace-normal"
      >
        <div className="flex flex-col gap-2 p-(--floating-content-inset)">
          <div className="flex items-center justify-between gap-3">
            <div className="font-medium text-muted-foreground text-xs">
              <T>Context Window</T>
            </div>
            {usage.limitTokens !== null && usedPercentage ? (
              <div className="text-secondary-label text-2xs tabular-nums">
                <span>{usedPercentage}</span>
                <span className="mx-1">·</span>
                <span>
                  {formatContextWindowTokens(usage.usedTokens, formattingLocale)}/
                  {formatContextWindowTokens(usage.limitTokens, formattingLocale)}
                </span>
              </div>
            ) : (
              <div className="text-secondary-label text-2xs tabular-nums">
                {formatContextWindowTokens(usage.usedTokens, formattingLocale)}
              </div>
            )}
          </div>
          {usage.limitTokens !== null ? (
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(normalizedPercentage)}
              aria-label={gt`Context window usage`}
            >
              <div
                className="h-full rounded-full transition-[width,background-color] duration-500 ease-out motion-reduce:transition-none"
                style={{ width: `${normalizedPercentage}%`, backgroundColor: usageColor }}
              />
            </div>
          ) : null}
          {categoryRows ? (
            <div className="text-2xs leading-4">
              <ContextCategoryList rows={categoryRows} />
            </div>
          ) : null}
          {compactsBeforeWindow ? (
            <>
              <div className="flex items-center justify-between gap-3 text-2xs leading-4">
                <span className="text-secondary-label">
                  <T>Auto-compacts at</T>
                </span>
                <span className="font-medium tabular-nums text-secondary-label">
                  {formatContextWindowTokens(usage.limitTokens, formattingLocale)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-2xs leading-4">
                <span className="text-secondary-label">
                  <T>Model window</T>
                </span>
                <span className="font-medium tabular-nums text-secondary-label">
                  {formatContextWindowTokens(modelWindowTokens, formattingLocale)}
                </span>
              </div>
            </>
          ) : null}
          {showTotalProcessed ? (
            <div className="flex items-center justify-between gap-3 text-2xs leading-4">
              <span className="text-secondary-label">
                <T>Total processed</T>
              </span>
              <span className="font-medium tabular-nums text-secondary-label">
                {formatContextWindowTokens(totalProcessedTokens, formattingLocale)}
              </span>
            </div>
          ) : null}
          {usage.cost != null ? (
            <div className="flex items-center justify-between gap-3 text-2xs leading-4">
              <span className="text-secondary-label">
                <T>Cost</T>
              </span>
              <span className="font-medium tabular-nums text-secondary-label">
                {formatContextWindowCost(usage.cost)}
              </span>
            </div>
          ) : null}
          {usage.compactsAutomatically && !compactsBeforeWindow ? (
            <div className="mt-1 text-pretty text-secondary-label text-2xs font-medium">
              {modelDisplayName && !usage.autoCompactThreshold
                ? gt`Context for ${{ model: modelDisplayName }} compacts automatically when needed.`
                : formatContextWindowCompactionMessage(usage.autoCompactThreshold)}
            </div>
          ) : null}
          {onCompact ? (
            <>
              <Button
                size="xs"
                variant="outline"
                className="mt-1 w-full justify-center"
                disabled={compactDisabled}
                onClick={onCompact}
              >
                <Minimize2Icon aria-hidden="true" />
                <T>Compact context</T>
              </Button>
              {compactDisabled && compactDisabledReason ? (
                <div className="text-pretty text-secondary-label text-2xs">
                  {compactDisabledReason}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function ContextWindowMeterPlaceholder() {
  return <span aria-hidden="true" className="size-6 shrink-0" />;
}
