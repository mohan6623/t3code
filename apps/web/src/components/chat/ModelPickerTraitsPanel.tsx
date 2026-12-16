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
import { type CSSProperties, memo, type ReactNode, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";
import { EffortLevelsMenuItems } from "./EffortLevelsMenu";
import { effortLevelLabel, visibleEffortChoices, withShortEffortLabels } from "./effortLevels";
import type { resolveRuntimeModeOption } from "./runtimeModeConfig";
import { RUNTIME_MODE_HUES, StepSlider } from "./StepSlider";
import {
  TraitsPicker,
  type TraitsMenuContentProps,
  type TraitsPersistence,
  useTraitsControls,
} from "./TraitsPicker";
import { useComposerMenuState } from "./useComposerMenuState";
import { useStillAnchor } from "./useStillAnchor";

type RuntimeModeOption = ReturnType<typeof resolveRuntimeModeOption>;
type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;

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
        stops={visibleEffortChoices(props.choices, hiddenEffortLevels, props.value).map(
          (choice) => ({ id: choice.id, label: effortLevelLabel(choice) }),
        )}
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

const CHIP_CLASS_NAME = "h-6 rounded-md px-1.5 font-normal text-xs sm:h-6 sm:text-xs";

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
function findFastTrait(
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
  const [previewMode, setPreviewMode] = useState<string | null>(null);
  const current =
    props.runtimeModeOptions.find((option) => option.mode === props.runtimeMode) ??
    props.runtimeModeOptions[0];
  if (!current) return null;
  const shownMode = previewMode ?? current.mode;
  return (
    <div className="grid gap-2.5">
      <StepSlider
        label={gt`Runtime mode`}
        stops={props.runtimeModeOptions.map((option) => ({
          id: option.mode,
          label: option.label,
          icon: option.icon,
          disabled: option.disabledReason !== undefined,
        }))}
        value={current.mode}
        onPreview={setPreviewMode}
        onChange={(mode) => {
          const option = props.runtimeModeOptions.find((candidate) => candidate.mode === mode);
          if (option) props.onRuntimeModeChange(option.mode);
        }}
      />
      {/* Every mode's text takes the same cell, so the popup keeps the tallest one's height. */}
      <div className="grid px-1">
        {props.runtimeModeOptions.map((option) => (
          <div
            key={option.mode}
            aria-hidden={option.mode !== shownMode}
            className={cn(
              "col-start-1 row-start-1 grid content-start gap-0.5",
              option.mode !== shownMode && "invisible",
            )}
          >
            <div className="font-medium text-xs">{option.label}</div>
            <div className="text-2xs text-muted-foreground">
              {option.disabledReason ?? option.description}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

/** The mode's icon in the colour its slider stop has. */
export function RuntimeModeIcon(props: { option: RuntimeModeOption; className?: string }) {
  const Icon = props.option.icon;
  return (
    <Icon
      data-composer-control-icon
      className={cn("shrink-0 text-(--runtime-mode-color)", props.className)}
      style={
        {
          "--runtime-mode-color": `oklch(var(--runtime-mode-lightness) 0.14 ${RUNTIME_MODE_HUES[props.option.mode]})`,
        } as CSSProperties
      }
      aria-hidden="true"
    />
  );
}

export const ModelPickerPermissionsChip = memo(function ModelPickerPermissionsChip(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const menuProps = useComposerMenuProps();
  const [open, setOpen] = useState(false);
  const { triggerRef, anchor } = useStillAnchor(open);
  const current =
    props.runtimeModeOptions.find((option) => option.mode === props.runtimeMode) ??
    props.runtimeModeOptions[0];
  if (!current) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <ComposerControl
            ref={triggerRef}
            size="sm"
            aria-label={gt`Runtime mode`}
            className={cn(CHIP_CLASS_NAME, "ms-auto shrink-0")}
          />
        }
      >
        <RuntimeModeIcon option={current} className="size-3.5" />
        <span>{current.label}</span>
        <ChevronUpIcon className="size-3 shrink-0 opacity-70" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" anchor={anchor} className="w-64" {...menuProps}>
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

  const showsSlider = !modelIsUnavailable && effortDescriptor !== null && effortChoices.length > 1;

  return (
    <div className="grid gap-2">
      {showsSlider && effortDescriptor ? (
        <EffortSlider
          label={effortDescriptor.label}
          choices={effortChoices}
          value={effortValue}
          lockedByPrompt={ultrathinkInBodyText}
          onChange={(value) => handleSelectChange(effortDescriptor, value)}
        />
      ) : null}
      <div
        className={cn(
          "flex min-w-0 items-center gap-1.5",
          // Reaches the popup's edges past its padding, so it reads as a divider.
          showsSlider && "-mx-2.5 border-t border-border/70 px-2.5 pt-2",
        )}
      >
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
 * Fork: the effort and other traits, as the dock shows them after the model name ("High"). The
 * model picker sets them; Fast has its own toggle, and a choice left at its default ("Standard")
 * says nothing, so both are left out.
 */
export function ComposerTraitsSummary(props: TraitsMenuContentProps & TraitsPersistence) {
  const resolve = useMessages();
  const { selected, modelSelection, reportedModelSelection } = useTraitsControls(props);
  const { descriptors, primarySelectDescriptor, ultrathinkPromptControlled, modelIsUnavailable } =
    selected;
  if (modelIsUnavailable) return null;
  const fastTrait = findFastTrait(descriptors, modelSelection, reportedModelSelection);
  const visibleDescriptors = descriptors.filter(
    (descriptor) =>
      descriptor.id !== fastTrait?.descriptor.id &&
      !(
        descriptor.type === "select" &&
        descriptor.id !== primarySelectDescriptor?.id &&
        getDescriptorStringValue(descriptor, modelSelection, reportedModelSelection) ===
          descriptor.options.find((option) => option.isDefault)?.id &&
        !isReasoningSelect(descriptor)
      ),
  );
  if (visibleDescriptors.length === 0) return null;
  const { label } = buildTraitsTriggerDisplay(
    {
      descriptors: visibleDescriptors.map(withShortEffortLabels),
      primarySelectDescriptorId: primarySelectDescriptor?.id ?? null,
      ultrathinkPromptControlled,
      modelSelection,
      reportedModelSelection,
    },
    resolve,
  );
  return label ? (
    <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
      <span aria-hidden>·</span>
      <span className="sr-only">, </span>
      {label}
    </span>
  ) : null;
}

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
  const { triggerRef, anchor } = useStillAnchor(open);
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
      descriptors: visibleDescriptors.map(withShortEffortLabels),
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
                ref={triggerRef}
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
        anchor={anchor}
        className={
          visibleEffortChoices(effortChoices, hiddenEffortLevels, effortValue).length >= 5
            ? "w-80"
            : "w-68"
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
