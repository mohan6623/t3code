import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { GaugeIcon, type LucideIcon, Minimize2Icon, TimerIcon } from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { useId, useState, type ReactNode } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { readUsagePagePreferences, saveUsagePagePreferences } from "../usage/usagePagePreferences";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  foldLimitRows,
  limitTone,
  nextPoolReset,
  poolSources,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
  type UsageTone,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
}

/** The selected provider's limit windows. Each row reads as room left and opens the usage page. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  // The redesign's key, so both versions of the app fold alike.
  const [folded, setFolded] = useLocalStorage(
    "thread-details:collapsed:Other limits",
    true,
    Schema.Boolean,
  );
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  if (!resolved && quotas.length === 0) return null;
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  const instanceWindows =
    resolved?.kind === "instance" &&
    !resolved.limits.needsUsageAccess &&
    limitsNotice(resolved.limits) === null
      ? resolved.limits.windows
      : null;

  // Fork: the redesign's limits: the provider, then a tile per window with the share left.
  if (resolved?.kind === "pool" || (instanceWindows !== null && instanceWindows.length > 0)) {
    const rows = [
      ...(resolved?.kind === "pool"
        ? resolved.windows.map((window) => ({
            window: {
              id: window.id,
              kind: window.kind,
              label: window.label,
              usedPercent: 100 - window.remainingPercent,
            },
            tile: <PoolRow key={window.id} window={window} now={now} />,
          }))
        : (instanceWindows ?? []).map((window) => ({
            window,
            tile: <LimitRow key={window.id} window={window} now={now} />,
          }))),
      ...quotas.map(({ key, accountLabel, window }) => ({
        window,
        tile: <LimitRow key={key} window={window} now={now} accountLabel={accountLabel} />,
      })),
    ];
    const fold = foldLimitRows(rows, provider?.driver, model);
    const providerLabel =
      provider?.displayName?.trim() || gt({ context: "usage limits row label" })`Limits`;
    return (
      <ThreadDetailsSection
        headingId="thread-details-usage-heading"
        title={gt`Usage limits`}
        showHeading={false}
        data-thread-details-compact-rows
      >
        <div className="flex min-h-6 items-center gap-2.5 ps-2.5 pe-1.5 text-xs text-muted-foreground">
          {provider ? (
            <ProviderInstanceIcon
              driverKind={provider.driver}
              displayName={providerLabel}
              size="compact"
              className="size-4"
              iconClassName="size-3.5 text-muted-foreground"
            />
          ) : null}
          <span className="min-w-0 truncate">{providerLabel}</span>
          <span className="ms-auto shrink-0">{gt({ context: "remaining usage" })`Left`}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 ps-1">
          {(folded ? fold.shown : rows).map((row) => row.tile)}
        </div>
        {fold.hidden.length > 0 ? (
          <Button
            size="micro"
            variant="ghost-muted"
            aria-expanded={!folded}
            onClick={() => setFolded(!folded)}
            className="ms-1"
          >
            {folded ? gt`Show ${{ count: fold.hidden.length }} more` : gt`Show fewer`}
          </Button>
        ) : null}
      </ThreadDetailsSection>
    );
  }

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        {resolved?.limits.needsUsageAccess && providerInstanceId !== null ? (
          <UsageAccessRow
            environmentId={environmentId}
            instanceId={providerInstanceId}
            providers={providers}
          />
        ) : (
          resolved &&
          (quotas.length === 0 || limitsNotice(resolved.limits) === null) && (
            <InstanceRows limits={resolved.limits} now={now} />
          )
        )}
        {quotas.map(({ key, accountLabel, window }) => (
          <LimitRow key={key} window={window} now={now} accountLabel={accountLabel} />
        ))}
      </div>
    </ThreadDetailsSection>
  );
}

function InstanceRows({
  limits,
  now,
}: {
  readonly limits: ServerProviderUsageLimits;
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const notice = limitsNotice(limits, m);
  if (notice) {
    return (
      <UsageRow
        label={gt({ context: "usage limits row label" })`Limits`}
        icon={TimerIcon}
        fill={null}
        tone={null}
        value={gt`Unavailable`}
        description={[notice]}
        tooltip={<span className="text-foreground">{notice}</span>}
        opensUsage
      />
    );
  }
  return limits.windows.map((window) => <LimitRow key={window.id} window={window} now={now} />);
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div className="col-span-3 grid h-6 grid-cols-subgrid items-center px-2.5">
        <span className="flex items-center gap-2.5 text-foreground/85">
          <TimerIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="col-span-2 text-end">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

/** The thread's context window. The bar fills as context is used, up to where it compacts. */
export function ThreadDetailsContext({
  usage,
  onCompact,
  compactUnavailableReason = null,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly onCompact?: (() => void) | undefined;
  /** Why compacting cannot start now; the button stays hoverable to say so. */
  readonly compactUnavailableReason?: string | null | undefined;
}) {
  // Fork: the bar ends at the auto-compact setting when it is below the model's window,
  // matching the composer's circle; the model's window moves to the tooltip.
  const maxTokens = usage.limitTokens != null && usage.limitTokens > 0 ? usage.limitTokens : null;
  const modelWindow = usage.maxTokens ?? null;
  const used =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.round(Math.max(0, Math.min(100, usage.usedPercentage)))
      : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const { inputTokens = null, cachedInputTokens = null, outputTokens = null } = usage;
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, locale);
  return (
    <ThreadDetailsSection
      headingId="thread-details-context-heading"
      title={gt`Context window`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      {/* Fork: the redesign's Compact button sits after the bar. */}
      <div className="flex min-w-0 items-center gap-1">
        <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
          <UsageRow
            label={gt({ context: "context window row label" })`Context`}
            icon={GaugeIcon}
            fill={used}
            tone={used === null ? null : used >= 90 ? "error" : used >= 80 ? "warning" : null}
            muted
            value={
              maxTokens !== null
                ? `${usedTokens} / ${formatContextWindowTokens(maxTokens, locale)}`
                : usedTokens
            }
            ariaValue={used !== null ? gt`${{ used }}% used` : gt`${{ usedTokens }} tokens used`}
            tooltip={
              <>
                <span className="text-foreground">
                  {used !== null
                    ? gt`Context: ${{ used }}% used`
                    : gt`Context: ${{ usedTokens }} tokens used`}
                </span>
                {maxTokens !== null ? (
                  <span className="text-muted-foreground">
                    {gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
                  </span>
                ) : null}
                {inputTokens !== null ? (
                  <span className="text-muted-foreground">
                    {cachedInputTokens !== null && cachedInputTokens > 0
                      ? gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}, ${{ cached: cachedInputTokens.toLocaleString(locale) }} cached`
                      : gt`Input: ${{ tokens: inputTokens.toLocaleString(locale) }}`}
                  </span>
                ) : null}
                {outputTokens !== null ? (
                  <span className="text-muted-foreground">
                    {gt`Output: ${{ tokens: outputTokens.toLocaleString(locale) }}`}
                  </span>
                ) : null}
                {threshold !== null && threshold > 0 ? (
                  <span className="text-muted-foreground">
                    {formatContextWindowCompactionMessage(threshold, m, locale)}
                  </span>
                ) : null}
                {modelWindow !== null && maxTokens !== null && maxTokens < modelWindow ? (
                  <span className="text-muted-foreground">
                    {gt`Model window: ${{ tokens: modelWindow.toLocaleString(locale) }} tokens`}
                  </span>
                ) : null}
              </>
            }
          />
        </div>
        {onCompact ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="secondary"
                  className="me-1"
                  aria-label={gt`Compact context`}
                  aria-disabled={compactUnavailableReason ? true : undefined}
                  onClick={compactUnavailableReason ? undefined : onCompact}
                />
              }
            >
              <Minimize2Icon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup side="top">
              {compactUnavailableReason ?? gt`Compact context`}
            </TooltipPopup>
          </Tooltip>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

function LimitRow({
  window,
  now,
  accountLabel,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
  readonly accountLabel?: string;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const pace = paceOf(window, now);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const details = [
    accountLabel || null,
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    window.resetsAt && resetsAt > now
      ? gt`Resets in ${{ duration: formatDuration(resetsAt - now, m) }} · ${{ time: formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m) }}`
      : null,
  ].filter((detail) => detail !== null);
  return (
    <LimitTile
      label={window.label}
      tone={limitTone(left)}
      value={`${displayed}%`}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      description={details}
      opensUsage
      tooltip={
        <>
          <span className="text-foreground">
            {showUsed
              ? gt`${{ label: window.label }}: ${{ used: displayed }}% used`
              : gt`${{ label: window.label }}: ${{ left }}% left`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

function PoolRow({ window, now }: { readonly window: LimitPoolWindow; readonly now: number }) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = window.remainingPercent;
  const displayed = usageLimitDisplayPercent(left, showUsed);
  const accounts = window.members.length;
  const from = poolSources(window);
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])];
  const next = nextPoolReset(window, now);
  const resetsAt = next?.member.window.resetsAt;
  const reset =
    next && resetsAt
      ? {
          duration: formatDuration(next.at - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  const details = [
    window.pace ? m(PACE_LABEL[window.pace]) : null,
    next && reset
      ? accounts > 1
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
        : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
      : null,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail) => detail !== null);
  return (
    <LimitTile
      label={window.label}
      tone={limitTone(left)}
      value={`${displayed}%`}
      ariaValue={showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left }}% left`}
      description={details}
      opensUsage
      tooltip={
        <>
          <span className="text-foreground">
            {showUsed
              ? accounts > 1
                ? gt`${{ label: window.label }}: ${{ used: displayed }}% used across ${{ accounts }} accounts`
                : gt`${{ label: window.label }}: ${{ used: displayed }}% used`
              : accounts > 1
                ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
                : gt`${{ label: window.label }}: ${{ left }}% left`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

/** Fork: the redesign's limit tile, a window's name and the share left, linking to the usage page. */
function LimitTile({
  label,
  tone,
  value,
  ariaValue,
  description,
  tooltip,
}: {
  readonly label: string;
  readonly tone: UsageTone;
  readonly value: string;
  readonly ariaValue: string;
  readonly description: readonly string[];
  readonly tooltip: ReactNode;
  readonly opensUsage?: boolean;
}) {
  const gt = useGT();
  const descriptionId = useId();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/usage"
            onClick={() =>
              saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" })
            }
            aria-label={gt`${{ label }}: ${{ value: ariaValue }}`}
            aria-describedby={description.length > 0 ? descriptionId : undefined}
            className="flex h-6 min-w-0 items-center justify-between gap-1 rounded-md px-1.5 text-xs outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]"
          />
        }
      >
        <span className="min-w-0 truncate text-foreground/85">{label}</span>
        <span
          className={cn(
            "shrink-0 tabular-nums",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : "text-foreground",
          )}
        >
          {value}
        </span>
        {description.length > 0 ? (
          <span id={descriptionId} hidden>
            {description.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          <span className="text-muted-foreground">{gt`Open usage`}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

/** One label, hairline, and value row; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  label,
  icon: Icon,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
}: {
  readonly label: string;
  readonly icon?: LucideIcon;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader announces after the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
}) {
  const gt = useGT();
  const descriptionId = useId();
  const rowProps = {
    "aria-label": gt`${{ label }}: ${{ value: ariaValue }}`,
    "aria-describedby": description.length > 0 ? descriptionId : undefined,
    className: cn(
      "col-span-3 grid h-6 grid-cols-subgrid items-center rounded-lg px-2.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      opensUsage
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link
              to="/usage"
              onClick={() =>
                saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" })
              }
              {...rowProps}
            />
          ) : (
            <div tabIndex={0} {...rowProps} />
          )
        }
      >
        <span className="flex max-w-28 min-w-0 items-center gap-2.5 text-foreground/85 group-hover:text-foreground">
          {Icon ? <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
          <span className="min-w-0 truncate">{label}</span>
        </span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20 forced-colors:outline">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  "forced-colors:bg-[Highlight]",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : muted
                        ? "bg-muted-foreground"
                        : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end whitespace-nowrap tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : "text-muted-foreground",
          )}
        >
          {value}
        </span>
        {description.length > 0 ? (
          <span id={descriptionId} hidden>
            {description.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
