import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { memo, useState } from "react";
import { CheckIcon, StarIcon } from "lucide-react";
import { getDisplayModelName, getProviderRowLabel } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { signalBarClassName } from "./UsageSummaryStyles";

// Fork: mounted only for the hovered row; reuses the usage badge's signal bars with tooltip labels.
function EffortBars(props: {
  choices: ReadonlyArray<{ id: string; label: string }>;
  onPick: (effort: string) => void;
}) {
  const gt = useGT();
  const [hovered, setHovered] = useState(-1);
  return (
    <div
      className="flex h-4 items-end pointer-coarse:hidden"
      data-model-effort-bars="true"
      onPointerLeave={() => setHovered(-1)}
    >
      {props.choices.slice(0, 6).map((choice, index) => (
        <SharedTooltipTrigger
          key={choice.id}
          label={choice.label}
          render={
            <button
              type="button"
              tabIndex={-1}
              aria-label={gt`Use with ${{ effort: choice.label }} effort`}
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
                  index <= hovered ? "bg-foreground" : "bg-foreground/15",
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
  jumpLabel?: string | null;
  disabledReason?: string | null;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
  effortChoices?: ReadonlyArray<{ id: string; label: string }>;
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
        className="size-4 shrink-0 self-start mt-0.5 text-muted-foreground"
        iconClassName="size-4"
      />
      <div className="min-w-0 flex-1 text-left">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className="min-w-0 truncate text-sm font-normal leading-snug"
            // Names the row in full on hover only when it is cut off.
            onPointerEnter={(event) => {
              const name = event.currentTarget;
              name.title = name.scrollWidth > name.clientWidth ? getDisplayModelName(model) : "";
            }}
          >
            {getDisplayModelName(model)}
          </div>
          {props.isSelected ? <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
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
        {props.showProvider && (
          <div className="mt-1 flex items-center gap-1.5">
            <span className="truncate text-xs font-normal leading-snug text-muted-foreground/70">
              {providerLabel}
            </span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {rowHovered && canShowEffortBars ? (
          <EffortBars
            choices={props.effortChoices ?? []}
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
                  "size-3.5 sm:size-3",
                  props.isFavorite
                    ? "fill-current text-warning"
                    : "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              />
            </Button>
          }
          label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          align="center"
        />
        {props.jumpLabel ? <Kbd>{props.jumpLabel}</Kbd> : null}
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
