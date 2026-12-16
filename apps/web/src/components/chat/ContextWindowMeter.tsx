import { Button } from "../ui/button";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import {
  contextWindowSegments,
  formatContextWindowCost,
  type ContextWindowSegmentKind,
} from "./ContextWindowMeter.logic";
import { Minimize2Icon } from "lucide-react";
import { T, useGT } from "gt-react";
import { composerFloatingLayerProps } from "./composerEventScope";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "~/lib/utils";

const CONTEXT_SEGMENT_FILL: Record<ContextWindowSegmentKind, string> = {
  cached: "bg-black/80 dark:bg-white/80",
  input: "bg-black/50 dark:bg-white/50",
  output: "bg-black/32 dark:bg-white/32",
  reasoning: "bg-black/20 dark:bg-white/20",
  other: "bg-black/80 dark:bg-white/80",
};

/**
 * Fork: the details card's context bar, after the redesign's ContextWindowSegments: the used part
 * in tonal segments, the unused part in static dots. Decorative; its row announces the values.
 */
export function ContextWindowBar({ usage }: { usage: ContextWindowSnapshot }) {
  const used = Math.max(0, Math.min(100, usage.usedPercentage ?? 0));
  const segments = contextWindowSegments(usage);
  const largest = segments.reduce(
    (best, segment, index) => (segment.tokens > (segments[best]?.tokens ?? 0) ? index : best),
    0,
  );
  // A 1px gap and 2px minimum per segment, both shrinking together when the whole fill is tiny;
  // the largest segment gives up the width the minimums take.
  const gap = `min(1px, calc(100% / ${Math.max(1, segments.length * 2 - 1)}))`;
  const available = `(100% - ${Math.max(0, segments.length - 1)} * ${gap})`;
  const minimum = `min(2px, calc(${available} / ${Math.max(1, segments.length)}))`;
  const total = segments.reduce((sum, segment) => sum + segment.tokens, 0);
  return (
    <span
      aria-hidden
      data-context-window-bar
      className="relative block h-1 min-w-0 overflow-hidden rounded-full bg-black/10 dark:bg-white/6 forced-colors:outline"
    >
      <span className="absolute inset-y-0 start-0 flex" style={{ width: `${used}%`, gap }}>
        {segments.map((segment, index) => (
          <span
            key={segment.kind}
            className={cn("h-full", CONTEXT_SEGMENT_FILL[segment.kind])}
            style={{
              minWidth: minimum,
              flexGrow: index === largest ? 1 : 0,
              flexShrink: index === largest ? 1 : 0,
              flexBasis:
                index === largest
                  ? 0
                  : `max(${minimum}, calc(${available} * ${segment.tokens / Math.max(1, total)}))`,
            }}
          />
        ))}
      </span>
      <span
        className="absolute inset-y-0 end-0 text-foreground context-unused-dots"
        style={{ width: `${100 - used}%` }}
      />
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
