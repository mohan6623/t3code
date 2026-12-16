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

/** Each token kind's share of the foreground colour; close tones that blend into one bar. */
const CONTEXT_SEGMENT_TONE: Record<ContextWindowSegmentKind, number> = {
  cached: 78,
  input: 62,
  output: 50,
  reasoning: 42,
  other: 78,
};

/** The fill's tones, each blended from the middle of its token kind's share into the next. */
function contextFillBackground(usage: ContextWindowSnapshot): string {
  const segments = contextWindowSegments(usage);
  const total = segments.reduce((sum, segment) => sum + segment.tokens, 0);
  const tone = (kind: ContextWindowSegmentKind) =>
    `color-mix(in srgb, var(--foreground) ${CONTEXT_SEGMENT_TONE[kind]}%, transparent)`;
  if (segments.length < 2 || total <= 0) return tone(segments[0]?.kind ?? "other");
  let start = 0;
  const stops = segments.map((segment) => {
    const middle = start + segment.tokens / total / 2;
    start += segment.tokens / total;
    return `${tone(segment.kind)} ${(middle * 100).toFixed(1)}%`;
  });
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

/**
 * Fork: the details card's context bar, after the redesign's ContextWindowSegments: a thin
 * rounded track with one rounded fill. Decorative; its row announces the values.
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
        className={cn("block h-full rounded-full rtl:-scale-x-100", used > 0 && "min-w-1")}
        style={{ width: `${used}%`, background: contextFillBackground(usage) }}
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
