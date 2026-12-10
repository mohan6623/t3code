import { Button } from "../ui/button";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { formatContextWindowTokens } from "~/lib/contextWindow";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { contextWindowSegments, formatContextWindowCompactionMessage } from "./compaction.logic";
import { formatContextWindowCost } from "./ContextWindowMeter.logic";
import { Minimize2Icon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import { composerFloatingLayerProps } from "./composerEventScope";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "~/lib/utils";

/** The details row can reserve visible notches without changing the used/max fill. */
export function ContextWindowSegments({
  usage,
  minSegmentWidth = 0,
}: {
  usage: ContextWindowSnapshot;
  minSegmentWidth?: number;
}) {
  const gt = useGT();
  const percentage = Math.max(0, Math.min(100, usage.usedPercentage ?? 0));
  const messages = useMessages();
  const segments = contextWindowSegments(usage, messages);
  const largest = segments.reduce((max, segment) => Math.max(max, segment.tokens), 0);
  const largestIndex = segments.findIndex((segment) => segment.tokens === largest);
  // When the entire used fill is tiny, scale gaps and minimums down together.
  const gap = `min(1px, calc(100% / ${segments.length * 2 - 1}))`;
  const available = `(100% - ${segments.length - 1} * ${gap})`;
  const minimum = `min(${minSegmentWidth}px, calc(${available} / ${segments.length}))`;
  return (
    <span
      className="block h-1 min-w-0 overflow-hidden rounded-full bg-black/10 dark:bg-white/[0.063]"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percentage)}
      aria-label={gt`Context window usage`}
    >
      <span
        className="flex h-full gap-px overflow-hidden"
        style={{ width: `${percentage}%`, ...(minSegmentWidth > 0 ? { gap } : {}) }}
      >
        {segments.map((segment, index) => (
          <span
            key={segment.label}
            className={cn("h-full min-w-0 basis-0", segment.color)}
            style={
              minSegmentWidth > 0
                ? {
                    minWidth: minimum,
                    flexGrow: index === largestIndex ? 1 : 0,
                    flexBasis:
                      index === largestIndex
                        ? 0
                        : `max(${minimum}, calc(${available} * ${segment.tokens / Math.max(1, usage.usedTokens)}))`,
                  }
                : { flexGrow: segment.tokens }
            }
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
            <div className="text-meta text-muted-foreground">
              <T>Context Window</T>
            </div>
            {usage.limitTokens !== null && usedPercentage ? (
              <div className="flex items-center gap-2 text-caption text-secondary-label tabular-nums">
                <span>{usedPercentage}</span>
                <span>
                  {formatContextWindowTokens(usage.usedTokens, formattingLocale)}/
                  {formatContextWindowTokens(usage.limitTokens, formattingLocale)}
                </span>
              </div>
            ) : (
              <div className="text-caption text-secondary-label tabular-nums">
                {formatContextWindowTokens(usage.usedTokens, formattingLocale)}
              </div>
            )}
          </div>
          {usage.limitTokens !== null ? (
            <div
              className="h-1.5 w-full overflow-hidden rounded-full surface-badge"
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
              <div className="flex items-center justify-between gap-3 text-caption">
                <span className="text-secondary-label">
                  <T>Auto-compacts at</T>
                </span>
                <span className="tabular-nums text-secondary-label">
                  {formatContextWindowTokens(usage.limitTokens, formattingLocale)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 text-caption">
                <span className="text-secondary-label">
                  <T>Model window</T>
                </span>
                <span className="tabular-nums text-secondary-label">
                  {formatContextWindowTokens(modelWindowTokens, formattingLocale)}
                </span>
              </div>
            </>
          ) : null}
          {showTotalProcessed ? (
            <div className="flex items-center justify-between gap-3 text-caption">
              <span className="text-secondary-label">
                <T>Total processed</T>
              </span>
              <span className="tabular-nums text-secondary-label">
                {formatContextWindowTokens(totalProcessedTokens, formattingLocale)}
              </span>
            </div>
          ) : null}
          {usage.cost != null ? (
            <div className="flex items-center justify-between gap-3 text-caption">
              <span className="text-secondary-label">
                <T>Cost</T>
              </span>
              <span className="tabular-nums text-secondary-label">
                {formatContextWindowCost(usage.cost)}
              </span>
            </div>
          ) : null}
          {usage.compactsAutomatically && !compactsBeforeWindow ? (
            <div className="mt-1 text-pretty text-caption text-secondary-label">
              {modelDisplayName && !usage.autoCompactThreshold
                ? gt`Context for ${{ model: modelDisplayName }} compacts automatically when needed.`
                : formatContextWindowCompactionMessage(usage.autoCompactThreshold)}
            </div>
          ) : null}
          {onCompact ? (
            <>
              <Button
                size="xs"
                variant="secondary"
                className="mt-1 w-full justify-center"
                disabled={compactDisabled}
                onClick={onCompact}
              >
                <Minimize2Icon aria-hidden="true" />
                <T>Compact context</T>
              </Button>
              {compactDisabled && compactDisabledReason ? (
                <div className="text-pretty text-caption text-secondary-label">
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
