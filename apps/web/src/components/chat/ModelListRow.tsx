import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { T, useGT } from "gt-react";
import { memo, useState } from "react";
import { CheckIcon, StarIcon } from "lucide-react";
import { getDisplayModelName, getProviderRowLabel } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { cn } from "~/lib/utils";
import { effortLevelLabel } from "./effortLevels";
import { textDirection } from "~/textDirection";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { signalBarClassName } from "./UsageSummaryStyles";

// Fork: mounted only for the hovered row; reuses the usage badge's signal bars with tooltip labels.
function EffortBars(props: {
  choices: ReadonlyArray<{ id: string; label: string }>;
  value: string | null;
  onPick: (effort: string) => void;
}) {
  const gt = useGT();
  const [hovered, setHovered] = useState(-1);
  const lit =
    hovered >= 0 ? hovered : props.choices.findIndex((choice) => choice.id === props.value);
  return (
    <div
      className="flex h-4 items-end pointer-coarse:hidden"
      data-model-effort-bars="true"
      onPointerLeave={() => setHovered(-1)}
    >
      {props.choices.slice(0, 6).map((choice, index) => (
        <SharedTooltipTrigger
          key={choice.id}
          label={effortLevelLabel(choice)}
          render={
            <button
              type="button"
              tabIndex={-1}
              aria-label={gt`Use with ${{ effort: effortLevelLabel(choice) }} effort`}
              className="flex h-4 w-2 cursor-pointer items-end justify-center"
              onPointerEnter={() => setHovered(index)}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                props.onPick(choice.id);
              }}
            >
              <span
                className={cn(
                  signalBarClassName(index),
                  "transition-colors",
                  index <= lit ? "bg-foreground" : "bg-foreground/15",
                )}
              />
            </button>
          }
        />
      ))}
    </div>
  );
}

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  customLogoUrl?: string | undefined;
  isFavorite: boolean;
  isSelected: boolean;
  showProvider: boolean;
  showNewBadge?: boolean;
  unavailable?: boolean;
  notice?: string | undefined;
  disabledReason?: string | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
  effortChoices?: ReadonlyArray<{ id: string; label: string }>;
  effort?: string | null;
  onPickEffort?: (instanceId: ProviderInstanceId, slug: string, effort: string) => void;
}) {
  const gt = useGT();
  const [rowHovered, setRowHovered] = useState(false);
  const canShowEffortBars =
    Boolean(props.onPickEffort) && !props.disabledReason && (props.effortChoices?.length ?? 0) > 1;
  const model = {
    slug: props.slug,
    name: props.name,
    subProvider: props.subProvider,
  };
  const providerLabel = getProviderRowLabel(props.providerDisplayName, props.subProvider);

  const row = (
    <ComboboxItem
      hideIndicator
      index={props.index}
      value={modelPickerModelKey(props.instanceId, props.slug)}
      disabled={Boolean(props.disabledReason)}
      onPointerEnter={canShowEffortBars ? () => setRowHovered(true) : undefined}
      onPointerLeave={canShowEffortBars ? () => setRowHovered(false) : undefined}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
    >
      {/* Fork: every row leads with its provider's icon, as in the redesign's picker. */}
      <ProviderInstanceIcon
        driverKind={props.driverKind}
        displayName={props.providerDisplayName}
        accentColor={props.providerAccentColor}
        acpRegistryAgentId={props.acpRegistryAgentId}
        acpRegistryIconUrl={props.acpRegistryIconUrl}
        customLogoUrl={props.customLogoUrl}
        className="size-3.5 shrink-0 text-muted-foreground"
        iconClassName="size-3.5"
      />
      <div className="min-w-0 flex-1 text-left">
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className="min-w-0 truncate text-sm font-normal leading-snug sm:text-xs"
            // Names the row in full on hover only when it is cut off.
            onPointerEnter={(event) => {
              const name = event.currentTarget;
              name.title = name.scrollWidth > name.clientWidth ? getDisplayModelName(model) : "";
            }}
          >
            {getDisplayModelName(model)}
          </div>
          {props.showProvider ? (
            <span className="min-w-0 shrink-2 truncate text-2xs text-muted-foreground">
              {providerLabel}
            </span>
          ) : null}
          {props.isSelected ? <CheckIcon className="size-3 shrink-0" aria-hidden="true" /> : null}
          {props.showNewBadge ? (
            <span
              className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground"
              aria-label={gt`New model`}
            >
              {gt({ context: "badge on a newly added model" })`New`}
            </span>
          ) : null}
          {props.unavailable ? (
            <Badge variant="outline" size="sm">
              <T context="badge on a model that cannot be selected">Unavailable</T>
            </Badge>
          ) : null}
        </div>
        {props.notice ? (
          <div
            className="mt-1 text-xs font-normal leading-snug text-muted-foreground wrap-break-word"
            dir={textDirection(props.notice)}
          >
            {props.notice}
          </div>
        ) : null}
      </div>

      {/* The buttons reach into the row's padding, so they do not make it taller. */}
      <div className="-my-1 flex shrink-0 items-center gap-1">
        {rowHovered && canShowEffortBars ? (
          <EffortBars
            choices={props.effortChoices ?? []}
            value={props.effort ?? null}
            onPick={(effort) => props.onPickEffort?.(props.instanceId, props.slug, effort)}
          />
        ) : null}
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              onClick={(event) => {
                event.stopPropagation();
                props.onToggleFavorite(props.instanceId, props.slug);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape") event.stopPropagation();
              }}
              disabled={Boolean(props.disabledReason)}
              aria-label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
            >
              <StarIcon
                className={cn(
                  "size-3",
                  "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
                  props.isFavorite && "fill-current text-warning",
                )}
              />
            </Button>
          }
          label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          align="center"
        />
      </div>
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <SharedTooltipTrigger
      render={row}
      label={props.disabledReason}
      side="left"
      align="center"
      disabled={false}
    />
  );
});
