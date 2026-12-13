// Fork: the model picker's bottom panel, after the redesign's picker. Effort is a slider, the
// other traits are chips, and permissions open their own slider.
import {
  buildTraitsTriggerDisplay,
  getDescriptorStringValue,
  isReasoningSelect,
  replaceDescriptorCurrentValue,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor, RuntimeMode } from "@t3tools/contracts";
import { getProviderOptionCurrentLabel } from "@t3tools/shared/model";
import { T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  BrainIcon,
  ChevronUpIcon,
  FingerprintIcon,
  GaugeIcon,
  type LucideIcon,
  SlidersHorizontalIcon,
  ZapIcon,
} from "lucide-react";
import { memo, type ReactNode, useRef, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";
import { EffortLevelsMenuItems } from "./EffortLevelsMenu";
import { visibleEffortChoices } from "./effortLevels";
import type { resolveRuntimeModeOption } from "./runtimeModeConfig";
import {
  TraitsPicker,
  type TraitsMenuContentProps,
  type TraitsPersistence,
  useTraitsControls,
} from "./TraitsPicker";
import { useComposerMenuState } from "./useComposerMenuState";

type RuntimeModeOption = ReturnType<typeof resolveRuntimeModeOption>;
type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;

interface SliderStop {
  id: string;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
}

// The thumb's half width plus a little air, so the end stops' labels stay inside the track.
const STOP_INSET_PX = 16;

function stopLeft(index: number, count: number) {
  return `calc(${STOP_INSET_PX}px + (100% - ${STOP_INSET_PX * 2}px) * ${count > 1 ? index / (count - 1) : 0})`;
}

// More names than this run into each other at the panel's width.
const MAX_STOP_LABELS = 5;

/** With many stops, names the current one, and each end unless the current name would touch it. */
function showsStopLabel(stopIndex: number, index: number, count: number) {
  if (count <= MAX_STOP_LABELS || stopIndex === index) return true;
  if (stopIndex === 0) return index < 0 || index > 1;
  return stopIndex === count - 1 && index < count - 2;
}

export const StepSlider = memo(function StepSlider(props: {
  label: string;
  stops: ReadonlyArray<SliderStop>;
  value: string | null;
  disabled?: boolean;
  showLabels?: boolean;
  onChange: (id: string) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const count = props.stops.length;
  const index = props.stops.findIndex((stop) => stop.id === props.value);

  const pick = (next: number) => {
    const stop = props.stops[next];
    if (!stop || stop.disabled || props.disabled || next === index) return;
    props.onChange(stop.id);
  };
  const stopAt = (clientX: number) => {
    const track = trackRef.current;
    if (!track || count === 0) return -1;
    const rect = track.getBoundingClientRect();
    const usable = rect.width - STOP_INSET_PX * 2;
    const ratio = usable > 0 ? (clientX - rect.left - STOP_INSET_PX) / usable : 0;
    return Math.min(count - 1, Math.max(0, Math.round(ratio * (count - 1))));
  };
  const step = (direction: 1 | -1) => {
    for (let next = index + direction; next >= 0 && next < count; next += direction) {
      if (!props.stops[next]?.disabled) return pick(next);
    }
  };

  return (
    <div className={cn("select-none", props.disabled && "opacity-60")}>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={props.disabled ? -1 : 0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, count - 1)}
        aria-valuenow={Math.max(0, index)}
        aria-valuetext={props.stops[index]?.label}
        aria-disabled={props.disabled || undefined}
        data-model-picker-slider="true"
        className={cn(
          "relative h-7 touch-none rounded-full bg-foreground/6 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          props.disabled ? "cursor-not-allowed" : "cursor-pointer",
        )}
        onPointerDown={(event) => {
          if (props.disabled || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pick(stopAt(event.clientX));
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(stopAt(event.clientX));
        }}
        onKeyDown={(event) => {
          const direction =
            event.key === "ArrowRight" || event.key === "ArrowUp"
              ? 1
              : event.key === "ArrowLeft" || event.key === "ArrowDown"
                ? -1
                : null;
          if (direction !== null) step(direction);
          else if (event.key === "Home") pick(props.stops.findIndex((stop) => !stop.disabled));
          else if (event.key === "End") pick(props.stops.findLastIndex((stop) => !stop.disabled));
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {index >= 0 ? (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-0 rounded-full bg-linear-to-r from-primary/5 to-primary/45 transition-[width] duration-150 ease-out"
            style={{ width: `calc(${stopLeft(index, count)} + ${STOP_INSET_PX - 2}px)` }}
          />
        ) : null}
        {props.stops.map((stop, stopIndex) => {
          const Icon = stop.icon;
          return (
            <span
              key={stop.id}
              aria-hidden="true"
              className={cn(
                "absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center",
                stop.disabled && "opacity-35",
              )}
              style={{ left: stopLeft(stopIndex, count) }}
            >
              {Icon ? (
                <Icon
                  className={cn(
                    "size-3.5",
                    stopIndex === index ? "text-transparent" : "text-muted-foreground",
                  )}
                />
              ) : (
                <span className="size-1 rounded-full bg-muted-foreground/60" />
              )}
            </span>
          );
        })}
        {index >= 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-1/2 flex h-5 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-foreground text-background shadow-sm transition-[left] duration-150 ease-out"
            style={{ left: stopLeft(index, count) }}
          >
            {(() => {
              const Icon = props.stops[index]?.icon;
              return Icon ? <Icon className="size-3" /> : null;
            })()}
          </span>
        ) : null}
      </div>
      {props.showLabels ? (
        <div className="relative mt-1.5 h-4" aria-hidden="true">
          {props.stops.map((stop, stopIndex) => {
            if (!showsStopLabel(stopIndex, index, count)) return null;
            // A long end name, such as "persistent", grows inward instead of past the panel.
            const atStart = stopIndex === 0;
            const atEnd = stopIndex === count - 1;
            return (
              <button
                key={stop.id}
                type="button"
                tabIndex={-1}
                disabled={props.disabled || stop.disabled}
                className={cn(
                  "absolute top-0 cursor-pointer whitespace-nowrap text-xs leading-4 transition-colors first-letter:uppercase disabled:cursor-not-allowed",
                  atStart ? "left-2" : atEnd ? "right-2" : "-translate-x-1/2",
                  stopIndex === index
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                style={atStart || atEnd ? undefined : { left: stopLeft(stopIndex, count) }}
                onClick={() => pick(stopIndex)}
              >
                {stop.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
});

/** The effort slider, without the levels hidden in Settings. Right-click picks which levels show. */
const EffortSlider = memo(function EffortSlider(props: {
  label: string;
  choices: ReadonlyArray<{ id: string; label: string }>;
  value: string | null;
  lockedByPrompt: boolean;
  onChange: (id: string) => void;
}) {
  const hiddenEffortLevels = useClientSettings((settings) => settings.hiddenEffortLevels);
  const menuProps = useComposerMenuProps();
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className="grid gap-1"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuPosition({ x: event.clientX, y: event.clientY });
      }}
    >
      <StepSlider
        label={props.label}
        stops={visibleEffortChoices(props.choices, hiddenEffortLevels, props.value)}
        value={props.value}
        disabled={props.lockedByPrompt}
        showLabels
        onChange={props.onChange}
      />
      {props.lockedByPrompt ? (
        <p className="text-muted-foreground text-xs">
          <T>
            Your prompt contains &quot;ultrathink&quot; in the text. Remove it to change this
            option.
          </T>
        </p>
      ) : null}
      <Menu open={menuPosition !== null} onOpenChange={(open) => !open && setMenuPosition(null)}>
        <MenuPopup
          anchor={
            menuPosition
              ? {
                  getBoundingClientRect: () => new DOMRect(menuPosition.x, menuPosition.y, 0, 0),
                }
              : undefined
          }
          align="start"
          side="top"
          {...menuProps}
        >
          <EffortLevelsMenuItems />
        </MenuPopup>
      </Menu>
    </div>
  );
});

function traitIcon(descriptor: ProviderOptionDescriptor): LucideIcon {
  switch (descriptor.id) {
    case "fastMode":
      return ZapIcon;
    case "thinking":
      return BrainIcon;
    case "agent":
      return BotIcon;
    case "cyberAccessProgram":
      return FingerprintIcon;
    default:
      return SlidersHorizontalIcon;
  }
}

const CHIP_CLASS_NAME = "h-7 rounded-lg px-2 font-normal text-xs sm:text-xs";

function isFastChoice(option: { id: string; label: string }) {
  return option.id === "fast" || option.label.toLowerCase() === "fast";
}

export type FastTraitDescriptor =
  | {
      readonly kind: "boolean";
      readonly descriptor: Extract<ProviderOptionDescriptor, { type: "boolean" }>;
      readonly on: boolean;
    }
  | {
      readonly kind: "select";
      readonly descriptor: SelectDescriptor;
      readonly fastOption: { readonly id: string; readonly label: string };
      readonly standardOption: { readonly id: string; readonly label: string };
      readonly on: boolean;
    };

/** Fork: finds a binary Fast mode trait (boolean fastMode or two-choice Standard/Fast tier). */
export function findFastTrait(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
  modelSelection: Parameters<typeof getDescriptorStringValue>[1],
  reportedModelSelection: Parameters<typeof getDescriptorStringValue>[2],
): FastTraitDescriptor | null {
  for (const descriptor of descriptors) {
    if (descriptor.type === "boolean" && descriptor.id === "fastMode") {
      return { kind: "boolean", descriptor, on: descriptor.currentValue === true };
    }
  }
  for (const descriptor of descriptors) {
    if (descriptor.type !== "select" || isReasoningSelect(descriptor)) continue;
    const choices = selectableProviderOptionChoices(descriptor);
    if (choices.length !== 2) continue;
    const fastOption = choices.find(isFastChoice);
    const standardOption = choices.find((option) => !isFastChoice(option));
    if (!fastOption || !standardOption) continue;
    const value = getDescriptorStringValue(descriptor, modelSelection, reportedModelSelection);
    return {
      kind: "select",
      descriptor,
      fastOption,
      standardOption,
      on: value === fastOption.id,
    };
  }
  return null;
}

function BooleanTraitChip(props: {
  descriptor: Extract<ProviderOptionDescriptor, { type: "boolean" }>;
  onToggle: (value: boolean) => void;
}) {
  const on = props.descriptor.currentValue === true;
  const Icon = traitIcon(props.descriptor);
  return (
    <ComposerControl
      size="sm"
      aria-pressed={on}
      className={cn(
        CHIP_CLASS_NAME,
        on
          ? "bg-warning/15 text-warning aria-pressed:bg-warning/15 aria-pressed:text-warning aria-pressed:hover:bg-warning/20"
          : "bg-foreground/6",
      )}
      onClick={() => props.onToggle(!on)}
    >
      <ComposerControlIcon icon={Icon} size="sm" className={on ? "text-warning" : undefined} />
      <span>{props.descriptor.label}</span>
    </ComposerControl>
  );
}

function SelectTraitChip(props: {
  descriptor: SelectDescriptor;
  value: string | null;
  currentLabel: string | null | undefined;
  onChange: (value: string) => void;
}) {
  const menuProps = useComposerMenuProps();
  const choices = selectableProviderOptionChoices(props.descriptor);
  // A tier that is only "fast or not" reads as the redesign's Fast toggle.
  const fast = choices.length === 2 ? choices.find(isFastChoice) : undefined;
  const notFast = choices.find((option) => !isFastChoice(option));
  if (fast && notFast) {
    const on = props.value === fast.id;
    return (
      <ComposerControl
        size="sm"
        aria-pressed={on}
        aria-label={`${props.descriptor.label}: ${props.currentLabel ?? ""}`}
        className={cn(
          CHIP_CLASS_NAME,
          on
            ? "bg-warning/15 text-warning aria-pressed:bg-warning/15 aria-pressed:text-warning aria-pressed:hover:bg-warning/20"
            : "bg-foreground/6",
        )}
        onClick={() => props.onChange(on ? notFast.id : fast.id)}
      >
        <ComposerControlIcon
          icon={ZapIcon}
          size="sm"
          className={on ? "fill-current text-warning" : undefined}
        />
        <span>{fast.label}</span>
      </ComposerControl>
    );
  }
  const Icon = traitIcon(props.descriptor);
  const isDefault = choices.find((option) => option.id === props.value)?.isDefault === true;
  return (
    <Menu>
      <MenuTrigger
        render={
          <ComposerControl
            size="sm"
            aria-label={`${props.descriptor.label}: ${props.currentLabel ?? ""}`}
            className={cn(CHIP_CLASS_NAME, "min-w-0 max-w-40 shrink bg-foreground/6")}
          />
        }
      >
        <ComposerControlIcon icon={Icon} size="sm" />
        <span className="min-w-0 truncate">
          {isDefault ? props.descriptor.label : (props.currentLabel ?? props.descriptor.label)}
        </span>
        <ChevronUpIcon className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      </MenuTrigger>
      <MenuPopup side="top" align="start" {...menuProps}>
        <div className="px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs">
          {props.descriptor.label}
        </div>
        <MenuRadioGroup value={props.value ?? ""} onValueChange={props.onChange}>
          {choices.map((option) => (
            <MenuRadioItem key={option.id} value={option.id} closeOnClick>
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

export const PermissionsSliderContent = memo(function PermissionsSliderContent(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const current =
    props.runtimeModeOptions.find((option) => option.mode === props.runtimeMode) ??
    props.runtimeModeOptions[0];
  if (!current) return null;
  return (
    <div className="grid gap-3">
      <StepSlider
        label={gt`Runtime mode`}
        stops={props.runtimeModeOptions.map((option) => ({
          id: option.mode,
          label: option.label,
          icon: option.icon,
          disabled: option.disabledReason !== undefined,
        }))}
        value={current.mode}
        onChange={(mode) => {
          const option = props.runtimeModeOptions.find((candidate) => candidate.mode === mode);
          if (option) props.onRuntimeModeChange(option.mode);
        }}
      />
      <div className="grid gap-0.5">
        <div className="font-medium text-sm">{current.label}</div>
        <div className="text-muted-foreground text-xs">
          {current.disabledReason ?? current.description}
        </div>
      </div>
    </div>
  );
});

export const ModelPickerPermissionsChip = memo(function ModelPickerPermissionsChip(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const menuProps = useComposerMenuProps();
  const [open, setOpen] = useState(false);
  const current =
    props.runtimeModeOptions.find((option) => option.mode === props.runtimeMode) ??
    props.runtimeModeOptions[0];
  if (!current) return null;
  const CurrentIcon = current.icon;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ComposerControl
            size="sm"
            aria-label={gt`Runtime mode`}
            className={cn(CHIP_CLASS_NAME, "ms-auto shrink-0")}
          />
        }
      >
        <CurrentIcon className="size-3.5 shrink-0 text-success" aria-hidden="true" />
        <span>{current.label}</span>
        <ChevronUpIcon className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" className="w-72" {...menuProps}>
        <PermissionsSliderContent
          runtimeMode={props.runtimeMode}
          runtimeModeOptions={props.runtimeModeOptions}
          onRuntimeModeChange={props.onRuntimeModeChange}
        />
      </PopoverPopup>
    </Popover>
  );
});

export const ModelPickerTraitsPanel = memo(function ModelPickerTraitsPanel(
  props: TraitsMenuContentProps & TraitsPersistence & { footerEnd?: ReactNode },
) {
  const { footerEnd, ...traitsProps } = props;
  const gt = useGT();
  const {
    selected,
    modelSelection,
    reportedModelSelection,
    handleSelectChange,
    updateDescriptors,
  } = useTraitsControls(traitsProps);
  const {
    descriptors,
    selectDescriptors,
    booleanDescriptors,
    primarySelectDescriptor,
    ultrathinkPromptControlled,
    ultrathinkInBodyText,
    modelIsUnavailable,
  } = selected;
  const effortDescriptor =
    primarySelectDescriptor && isReasoningSelect(primarySelectDescriptor)
      ? primarySelectDescriptor
      : null;
  const effortChoices = effortDescriptor ? selectableProviderOptionChoices(effortDescriptor) : [];
  const effortValue =
    effortDescriptor && ultrathinkPromptControlled
      ? "ultrathink"
      : getDescriptorStringValue(effortDescriptor, modelSelection, reportedModelSelection);
  const chipSelects = selectDescriptors.filter((descriptor) => descriptor !== effortDescriptor);

  return (
    <div className="grid gap-2.5">
      {modelIsUnavailable ? null : effortDescriptor && effortChoices.length > 1 ? (
        <EffortSlider
          label={effortDescriptor.label}
          choices={effortChoices}
          value={effortValue}
          lockedByPrompt={ultrathinkInBodyText}
          onChange={(value) => handleSelectChange(effortDescriptor, value)}
        />
      ) : null}
      <div className="flex min-w-0 items-center gap-1.5">
        {modelIsUnavailable
          ? descriptors.map((descriptor) => {
              const value = getProviderOptionCurrentLabel(
                descriptor,
                modelSelection,
                reportedModelSelection,
              );
              return value ? (
                <span key={descriptor.id} className="text-muted-foreground text-xs">
                  {gt`${{ option: descriptor.label }}: ${{ value }}`}
                </span>
              ) : null;
            })
          : null}
        {modelIsUnavailable
          ? null
          : booleanDescriptors.map((descriptor) => (
              <BooleanTraitChip
                key={descriptor.id}
                descriptor={descriptor}
                onToggle={(value) =>
                  updateDescriptors(
                    replaceDescriptorCurrentValue(descriptors, descriptor.id, value),
                  )
                }
              />
            ))}
        {modelIsUnavailable
          ? null
          : chipSelects.map((descriptor) => (
              <SelectTraitChip
                key={descriptor.id}
                descriptor={descriptor}
                value={getDescriptorStringValue(descriptor, modelSelection, reportedModelSelection)}
                currentLabel={getProviderOptionCurrentLabel(
                  descriptor,
                  modelSelection,
                  reportedModelSelection,
                )}
                onChange={(value) => handleSelectChange(descriptor, value)}
              />
            ))}
        {footerEnd}
      </div>
    </div>
  );
});

/** Fork: one-click ⚡ Fast toggle sitting right after the model name in the composer. */
export const ComposerFastToggle = memo(function ComposerFastToggle(
  props: TraitsMenuContentProps &
    TraitsPersistence & {
      size?: ComposerControlSize;
      disabled?: boolean;
    },
) {
  const { size = "sm", disabled = false, ...traitsProps } = props;
  const gt = useGT();
  const {
    selected,
    modelSelection,
    reportedModelSelection,
    handleSelectChange,
    updateDescriptors,
  } = useTraitsControls(traitsProps);
  if (selected.modelIsUnavailable) return null;
  const fastTrait = findFastTrait(selected.descriptors, modelSelection, reportedModelSelection);
  if (!fastTrait) return null;
  const label = fastTrait.on ? gt`Fast mode: On` : gt`Fast mode: Off`;
  const toggle = () => {
    if (fastTrait.kind === "boolean") {
      updateDescriptors(
        replaceDescriptorCurrentValue(selected.descriptors, fastTrait.descriptor.id, !fastTrait.on),
      );
      return;
    }
    handleSelectChange(
      fastTrait.descriptor,
      fastTrait.on ? fastTrait.standardOption.id : fastTrait.fastOption.id,
    );
  };
  return (
    <SharedTooltipTrigger
      render={
        <ComposerControl
          size={size}
          disabled={disabled}
          aria-pressed={fastTrait.on}
          aria-label={label}
          data-composer-fast-toggle="true"
          className={cn(
            "shrink-0 px-1.5",
            fastTrait.on &&
              "bg-warning/15 text-warning aria-pressed:bg-warning/15 aria-pressed:text-warning aria-pressed:hover:bg-warning/20",
          )}
          onClick={toggle}
        />
      }
      label={label}
    >
      <ZapIcon
        className={cn(
          size === "xs" ? "size-3" : "size-3.5",
          fastTrait.on && "fill-current text-warning",
        )}
        aria-hidden="true"
      />
    </SharedTooltipTrigger>
  );
});

/**
 * Fork: the composer's effort control opens only the effort slider (plus any non-Fast trait chips
 * like Cyber Access underneath). Models without an effort slider fall back to the traits menu.
 */
export const ComposerEffortSliderPicker = memo(function ComposerEffortSliderPicker(
  props: TraitsMenuContentProps &
    TraitsPersistence & {
      size?: ComposerControlSize;
      hidden?: boolean;
      disabled?: boolean;
    },
) {
  const {
    size = "sm",
    hidden = false,
    disabled = false,
    triggerClassName,
    isComposerOwned,
    ...traitsProps
  } = props;
  const resolve = useMessages();
  const composerFloatingLayerProps = useComposerMenuProps();
  const [open, setOpen] = useComposerMenuState(hidden || disabled);
  const hiddenEffortLevels = useClientSettings((settings) => settings.hiddenEffortLevels);
  const {
    selected,
    modelSelection,
    reportedModelSelection,
    handleSelectChange,
    updateDescriptors,
  } = useTraitsControls(traitsProps);
  const {
    descriptors,
    selectDescriptors,
    booleanDescriptors,
    primarySelectDescriptor,
    ultrathinkPromptControlled,
    ultrathinkInBodyText,
    modelIsUnavailable,
  } = selected;
  const fastTrait = modelIsUnavailable
    ? null
    : findFastTrait(descriptors, modelSelection, reportedModelSelection);
  const fastDescriptorId = fastTrait?.descriptor.id ?? null;
  const visibleDescriptors = fastDescriptorId
    ? descriptors.filter((descriptor) => descriptor.id !== fastDescriptorId)
    : descriptors;
  if (visibleDescriptors.length === 0) return null;

  const effortDescriptor =
    primarySelectDescriptor && isReasoningSelect(primarySelectDescriptor)
      ? primarySelectDescriptor
      : null;
  const effortChoices = effortDescriptor ? selectableProviderOptionChoices(effortDescriptor) : [];

  if (modelIsUnavailable || !effortDescriptor || effortChoices.length <= 1) {
    return (
      <TraitsPicker
        {...props}
        size={size}
        hidden={hidden}
        disabled={disabled}
        {...(triggerClassName ? { triggerClassName } : {})}
        {...(isComposerOwned ? { isComposerOwned } : {})}
      />
    );
  }

  const { label: triggerLabel } = buildTraitsTriggerDisplay(
    {
      descriptors: visibleDescriptors,
      primarySelectDescriptorId: primarySelectDescriptor?.id ?? null,
      ultrathinkPromptControlled,
      modelSelection,
      reportedModelSelection,
    },
    resolve,
  );
  const effortValue = ultrathinkPromptControlled
    ? "ultrathink"
    : getDescriptorStringValue(effortDescriptor, modelSelection, reportedModelSelection);
  const secondaryBooleans = booleanDescriptors.filter(
    (descriptor) => descriptor.id !== fastDescriptorId,
  );
  const secondarySelects = selectDescriptors.filter(
    (descriptor) => descriptor !== effortDescriptor && descriptor.id !== fastDescriptorId,
  );
  const hasSecondaryChips = secondaryBooleans.length > 0 || secondarySelects.length > 0;
  const isCodexStyle = props.provider === "codex";

  return (
    <Popover open={open} onOpenChange={(nextOpen) => setOpen(nextOpen && !disabled)}>
      <SharedTooltipTrigger
        render={
          <PopoverTrigger
            render={
              <ComposerControl
                disabled={disabled}
                aria-label={triggerLabel}
                data-composer-shortcut={isComposerOwned ? "composer.effort" : undefined}
                size={size}
                className={cn(
                  isCodexStyle
                    ? "min-w-0 max-w-40 shrink justify-start overflow-hidden whitespace-nowrap sm:max-w-48"
                    : "shrink-0 whitespace-nowrap",
                  triggerClassName,
                )}
              />
            }
          />
        }
        label={triggerLabel}
      >
        {isCodexStyle ? (
          <span
            className={cn("flex min-w-0 w-full items-center", size === "xs" ? "gap-1" : "gap-1.5")}
          >
            <ComposerControlIcon icon={GaugeIcon} size={size} />
            <span data-composer-control-label className="min-w-0 truncate">
              {triggerLabel}
            </span>
          </span>
        ) : (
          <>
            <ComposerControlIcon icon={GaugeIcon} size={size} />
            <span data-composer-control-label>{triggerLabel}</span>
          </>
        )}
      </SharedTooltipTrigger>
      <PopoverPopup
        side="top"
        align="start"
        className={
          visibleEffortChoices(effortChoices, hiddenEffortLevels, effortValue).length >= 5
            ? "w-84"
            : "w-72"
        }
        {...(isComposerOwned ? composerFloatingLayerProps : {})}
      >
        <div className="grid gap-2.5">
          <EffortSlider
            label={effortDescriptor.label}
            choices={effortChoices}
            value={effortValue}
            lockedByPrompt={ultrathinkInBodyText}
            onChange={(value) => handleSelectChange(effortDescriptor, value)}
          />
          {hasSecondaryChips ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {secondaryBooleans.map((descriptor) => (
                <BooleanTraitChip
                  key={descriptor.id}
                  descriptor={descriptor}
                  onToggle={(value) =>
                    updateDescriptors(
                      replaceDescriptorCurrentValue(descriptors, descriptor.id, value),
                    )
                  }
                />
              ))}
              {secondarySelects.map((descriptor) => (
                <SelectTraitChip
                  key={descriptor.id}
                  descriptor={descriptor}
                  value={getDescriptorStringValue(
                    descriptor,
                    modelSelection,
                    reportedModelSelection,
                  )}
                  currentLabel={getProviderOptionCurrentLabel(
                    descriptor,
                    modelSelection,
                    reportedModelSelection,
                  )}
                  onChange={(value) => handleSelectChange(descriptor, value)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
});
