import { useLayoutEffect } from "react";
import { type StoreApi, useStore } from "zustand";
import type { ChatComposerProps } from "./ChatComposer";
import type { PromptUltrathink } from "./TraitsPicker";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { type AppModelOption } from "../../modelSelection";
import { useGT } from "gt-react";
import { CircleAlertIcon } from "lucide-react";
import { Fragment } from "react";
import { CompactComposerControlsMenu } from "./CompactComposerControlsMenu";
import { ModelPickerPermissionsChip } from "./ModelPickerTraitsPanel";
import { ComposerControl, ComposerControlSeparator } from "./ComposerControl";
import {
  ComposerFooterModeControls,
  ComposerModelPicker,
  type RuntimeModeOption,
} from "./ComposerFooterControls";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type { ServerProvider } from "@t3tools/contracts/server";
import { cn } from "~/lib/utils";
import { useApplyThreadModelPick } from "./useApplyThreadModelPick";
import { useStableCallback } from "../../hooks/useStableCallback";
import { resolveComposerDraftKey, useComposerDraftStore } from "../../composerDraftStore";
import {
  modelEffortValue,
  modelOptionsWithEffort,
  renderProviderTraitsMenuContent,
} from "./composerProviderState";
import {
  renderComposerFastToggle,
  renderComposerTraitsPicker,
  renderProviderTraitsPanel,
} from "./composerTraitsControls";
import type { useComposerProviderModel } from "./useComposerProviderModel";

/**
 * The composer footer controls: model picker, traits, mode controls and the overflow menu for
 * blocks that do not fit. Rendered in the expanded footer or the resting controls host.
 */
// Fork: the fork keeps its pre-3841 composer and dock; upstream's composer redesign (nightly 3841) changed this file.
// Keep the fork side here when syncing (see .github/workflows/fork-upstream-sync.yml).
export function ComposerControlsBar(props: {
  environmentId: EnvironmentId;
  workspaceCwd: string | null;
  routeKind: ChatComposerProps["routeKind"];
  routeThreadRef: ChatComposerProps["routeThreadRef"];
  draftId: ChatComposerProps["draftId"];
  selectedProvider: ProviderDriverKind;
  selectedInstanceId: ProviderInstanceId;
  selectedModel: string;
  selectedProviderModels: ServerProvider["models"];
  composerModelOptions: ReturnType<typeof useComposerProviderModel>["composerModelOptions"];
  reportedModelSelection: ChatComposerProps["reportedModelSelection"];
  promptUltrathink: PromptUltrathink;
  onPromptEdit: (edit: (prompt: string) => string) => void;
  compatibleRuntimeMode: RuntimeMode;
  compatibleRuntimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  handleRuntimeModeChange: (mode: RuntimeMode) => void;
  composerControlsCollapsed: boolean;
  composerControlsHidden: boolean;
  restingHiddenBlockCount: number;
  iconOnlyBlockCount: number;
  showLeadingSeparator: boolean;
  showProviderUnavailable: boolean;
  providerSetupInstanceId: ProviderInstanceId | undefined;
  onOpenProviderSetup: ChatComposerProps["onOpenProviderSetup"];
  onAddProvider: (() => void) | undefined;
  providerCatalogPending: boolean;
  isSendBusy: boolean;
  multipleModelsEnabled: boolean;
  multipleModelSelections: ChatComposerProps["multipleModelSelections"];
  onMultipleModelSelectionsChange: ChatComposerProps["onMultipleModelSelectionsChange"];
  selectedModelSelection: ModelSelection;
  onProviderModelSelect: ChatComposerProps["onProviderModelSelect"];
  activeThreadModelSelection: ChatComposerProps["activeThreadModelSelection"];
  selectedModelForPickerWithCustomFallback: string;
  lockedProvider: ChatComposerProps["lockedProvider"];
  lockedContinuationGroupKey: string | null;
  providerInstanceEntries: ReadonlyArray<ProviderInstanceEntry>;
  keybindings: ChatComposerProps["keybindings"];
  modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<AppModelOption>>;
  terminalOpen: boolean;
  modelPickerOpen: StoreApi<boolean>;
  modelPickerIconClassName: string | undefined;
  getModelDisabledReason: ChatComposerProps["getModelDisabledReason"];
}) {
  const {
    environmentId,
    routeKind,
    routeThreadRef,
    draftId,
    selectedProvider,
    selectedInstanceId,
    selectedModel,
    selectedProviderModels,
    composerModelOptions,
    reportedModelSelection,
    promptUltrathink,
    onPromptEdit,
    compatibleRuntimeMode,
    compatibleRuntimeModeOptions,
    handleRuntimeModeChange,
    composerControlsCollapsed,
    composerControlsHidden,
    restingHiddenBlockCount,
    iconOnlyBlockCount,
    showLeadingSeparator,
    showProviderUnavailable,
    providerSetupInstanceId,
    onOpenProviderSetup,
    onAddProvider,
    providerCatalogPending,
    isSendBusy,
    multipleModelsEnabled,
    multipleModelSelections,
    onMultipleModelSelectionsChange,
    selectedModelSelection,
    onProviderModelSelect,
    activeThreadModelSelection,
    selectedModelForPickerWithCustomFallback,
    lockedProvider,
    lockedContinuationGroupKey,
    providerInstanceEntries,
    keybindings,
    modelOptionsByInstance,
    terminalOpen,
    modelPickerOpen,
    modelPickerIconClassName,
    getModelDisabledReason,
  } = props;
  const pickerOpen = useStore(modelPickerOpen);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismiss the portaled menu before hidden composer controls paint
  useLayoutEffect(() => {
    if (composerControlsHidden && pickerOpen) modelPickerOpen.setState(false);
  }, [composerControlsHidden, pickerOpen, modelPickerOpen]);
  const gt = useGT();
  const applyThreadModelPick = useApplyThreadModelPick();
  const applyRouteThreadModelPick = useStableCallback(() => applyThreadModelPick(routeThreadRef));
  const setProviderModelOptions = useComposerDraftStore((store) => store.setProviderModelOptions);
  // Fork: the level each row's effort bars show as lit.
  const getModelEffort = (instanceId: ProviderInstanceId, model: string) => {
    const entry = providerInstanceEntries.find((candidate) => candidate.instanceId === instanceId);
    if (!entry) return null;
    const options =
      instanceId === selectedInstanceId && model === selectedModel
        ? composerModelOptions?.[instanceId]
        : useComposerDraftStore.getState().stickyOptionsByModelByProvider[instanceId]?.[model];
    return modelEffortValue(entry.models, model, entry.driverKind, options);
  };
  // Fork: a row's effort bar picks the model and its effort in one click, keeping the new model's
  // own saved Fast/Cyber settings rather than copying the previous model's.
  const pickModelWithEffort = useStableCallback(
    (instanceId: ProviderInstanceId, model: string, effort: string) => {
      const entry = providerInstanceEntries.find(
        (candidate) => candidate.instanceId === instanceId,
      );
      if (!entry) return;
      onProviderModelSelect(instanceId, model);
      const target = routeKind === "server" ? routeThreadRef : draftId;
      if (!target) return;
      const storeState = useComposerDraftStore.getState();
      const draftKey = resolveComposerDraftKey(storeState, target);
      const draftSelection = draftKey
        ? storeState.draftsByThreadKey[draftKey]?.modelSelectionByProvider[instanceId]
        : undefined;
      const isSameShownModel = instanceId === selectedInstanceId && model === selectedModel;
      if (!isSameShownModel && draftSelection?.model !== model) return;
      const baseOptions = isSameShownModel
        ? (draftSelection?.options ?? composerModelOptions?.[instanceId])
        : (draftSelection?.options ??
          storeState.stickyOptionsByModelByProvider[instanceId]?.[model]);
      const options = modelOptionsWithEffort(
        entry.models,
        model,
        entry.driverKind,
        baseOptions,
        effort,
      );
      if (!options) return;
      setProviderModelOptions(target, entry.driverKind, options, {
        instanceId,
        model,
        persistSticky: true,
      });
      if (routeKind === "server") applyRouteThreadModelPick();
    },
  );
  const providerTraitsMenuContent = renderProviderTraitsMenuContent({
    provider: selectedProvider,
    instanceId: selectedInstanceId,
    ...(routeKind === "server"
      ? { threadRef: routeThreadRef, onDraftModelOptionsChange: applyRouteThreadModelPick }
      : {}),
    ...(routeKind === "draft" && draftId ? { draftId } : {}),
    model: selectedModel,
    models: selectedProviderModels,
    modelOptions: composerModelOptions?.[selectedInstanceId],
    reportedModelSelection,
    promptUltrathink,
    onPromptEdit,
  });
  const providerTraitsPickerInput = {
    provider: selectedProvider,
    instanceId: selectedInstanceId,
    ...(routeKind === "server"
      ? { threadRef: routeThreadRef, onDraftModelOptionsChange: applyRouteThreadModelPick }
      : {}),
    ...(routeKind === "draft" && draftId ? { draftId } : {}),
    model: selectedModel,
    models: selectedProviderModels,
    modelOptions: composerModelOptions?.[selectedInstanceId],
    reportedModelSelection,
    promptUltrathink,
    onPromptEdit,
    isComposerOwned: true,
  } satisfies Parameters<typeof renderComposerTraitsPicker>[0];
  const providerTraitsPicker = renderComposerTraitsPicker(providerTraitsPickerInput);
  // Fork: the picker's own panel sets effort, traits and permissions without leaving it.
  const modelPickerPermissionsChip = (
    <ModelPickerPermissionsChip
      runtimeMode={compatibleRuntimeMode}
      runtimeModeOptions={compatibleRuntimeModeOptions}
      onRuntimeModeChange={handleRuntimeModeChange}
    />
  );
  const modelPickerFooter = renderProviderTraitsPanel(
    providerTraitsPickerInput,
    modelPickerPermissionsChip,
  ) ?? <div className="flex justify-end">{modelPickerPermissionsChip}</div>;
  const composerFastToggle = renderComposerFastToggle(providerTraitsPickerInput, {
    size: composerControlsCollapsed ? "xs" : "sm",
    disabled: providerCatalogPending || isSendBusy,
  });
  const restingProviderTraitsPicker = renderComposerTraitsPicker({
    ...providerTraitsPickerInput,
    size: composerControlsCollapsed ? "xs" : "sm",
    hidden: restingHiddenBlockCount > 1,
  });
  const restingBlockDefs = [
    ...(providerTraitsPicker
      ? [
          {
            id: "traits",
            content: restingProviderTraitsPicker,
          },
        ]
      : []),
    {
      id: "mode",
      content: (
        <ComposerFooterModeControls
          runtimeMode={compatibleRuntimeMode}
          runtimeModeOptions={compatibleRuntimeModeOptions}
          size={composerControlsCollapsed ? "xs" : "sm"}
          hidden={restingHiddenBlockCount > 0}
          iconOnly={composerControlsCollapsed}
          onRuntimeModeChange={handleRuntimeModeChange}
        />
      ),
    },
  ];
  const hiddenRestingBlockIds = restingBlockDefs
    .slice(restingBlockDefs.length - restingHiddenBlockCount)
    .map((def) => def.id);
  // Its own element, so typing (which rebuilds the controls around it) leaves it cached.
  const composerModelPicker = (
    <ComposerModelPicker
      environmentId={environmentId}
      workspaceCwd={props.workspaceCwd}
      compact={false}
      isComposerOwned
      disabled={providerCatalogPending || isSendBusy}
      multipleModelsEnabled={multipleModelsEnabled}
      multipleModelSelections={multipleModelSelections}
      onMultipleModelSelectionsChange={onMultipleModelSelectionsChange}
      selectedModelSelection={selectedModelSelection}
      onProviderModelSelect={onProviderModelSelect}
      activeInstanceId={
        providerCatalogPending
          ? (activeThreadModelSelection?.instanceId ?? selectedInstanceId)
          : selectedInstanceId
      }
      model={
        providerCatalogPending
          ? (activeThreadModelSelection?.model ?? selectedModelForPickerWithCustomFallback)
          : selectedModelForPickerWithCustomFallback
      }
      lockedProvider={lockedProvider}
      lockedContinuationGroupKey={lockedContinuationGroupKey}
      instanceEntries={providerInstanceEntries}
      keybindings={keybindings}
      modelOptionsByInstance={modelOptionsByInstance}
      size={composerControlsCollapsed ? "xs" : "sm"}
      triggerClassName={
        composerControlsCollapsed
          ? // Fork: the model name always shows. It truncates only as the last resort.
            "min-w-13 shrink text-xs!"
          : "-ms-2 min-w-13"
      }
      terminalOpen={terminalOpen}
      open={pickerOpen && !composerControlsHidden}
      instanceIndicatorBackground={
        composerControlsCollapsed
          ? "color-mix(in srgb, var(--chat-composer-glass-surface) var(--glass-opacity), transparent)"
          : "var(--contrast-input)"
      }
      // Fork: the logo keeps its own colours in the strip below the composer too.
      {...(modelPickerIconClassName
        ? { activeProviderIconClassName: modelPickerIconClassName }
        : {})}
      onOpenChange={modelPickerOpen.setState}
      footer={modelPickerFooter}
      onInstanceModelEffortChange={pickModelWithEffort}
      getModelEffort={getModelEffort}
      getModelDisabledReason={getModelDisabledReason}
      onOpenProviderSetup={onOpenProviderSetup}
      {...(onAddProvider ? { onAddProvider } : {})}
    />
  );
  return showProviderUnavailable ? (
    <ComposerControl
      type="button"
      disabled={!providerSetupInstanceId}
      onClick={() => {
        if (providerSetupInstanceId) {
          onOpenProviderSetup(providerSetupInstanceId);
        }
      }}
      data-chat-provider-unavailable="true"
      className="shrink-0"
    >
      <CircleAlertIcon className="size-4" />
      {providerSetupInstanceId ? gt`Open provider settings` : gt`No provider available`}
    </ComposerControl>
  ) : (
    <>
      {showLeadingSeparator ? (
        <ComposerControlSeparator
          size="xs"
          // Fork: first in the clipped controls host, so a negative start margin would hide it.
          className="ms-0 @max-[400px]/composer-surface:hidden"
          data-resting-controls-separator="true"
        />
      ) : null}
      {composerModelPicker}
      <>
        {restingBlockDefs.map((def, index) => {
          const hidden = index >= restingBlockDefs.length - restingHiddenBlockCount;
          return (
            <Fragment key={def.id}>
              {/* Fork: Fast sits right after the effort it speeds up, ahead of the access mode. */}
              {def.id === "mode" ? composerFastToggle : null}
              <div
                data-resting-block={def.id}
                data-composer-block-icon-only={
                  index >= restingBlockDefs.length - iconOnlyBlockCount ? "true" : "false"
                }
                aria-hidden={hidden || undefined}
                inert={hidden || undefined}
                className={cn(
                  "flex w-max min-w-max shrink-0 items-center gap-1",
                  hidden && "pointer-events-none invisible absolute",
                  index >= restingBlockDefs.length - iconOnlyBlockCount &&
                    "[&_[data-composer-control-label]]:pointer-events-none [&_[data-composer-control-label]]:invisible [&_[data-composer-control-label]]:absolute [&_[data-composer-control-label]]:w-max [&_[data-composer-control-label]]:max-w-none [&_[data-composer-control-compact-icon]]:[visibility:inherit] [&_[data-composer-control-compact-icon]]:relative",
                )}
              >
                {def.content}
              </div>
            </Fragment>
          );
        })}
        <div
          data-resting-controls-overflow
          aria-hidden={hiddenRestingBlockIds.length === 0 || undefined}
          inert={hiddenRestingBlockIds.length === 0 || undefined}
          className={cn(
            "min-w-0 shrink-0",
            hiddenRestingBlockIds.length === 0 && "pointer-events-none invisible absolute",
          )}
        >
          <CompactComposerControlsMenu
            runtimeMode={compatibleRuntimeMode}
            runtimeModeOptions={compatibleRuntimeModeOptions}
            size={composerControlsCollapsed ? "xs" : "sm"}
            hidden={hiddenRestingBlockIds.length === 0}
            traitsMenuContent={
              hiddenRestingBlockIds.includes("traits") ? providerTraitsMenuContent : undefined
            }
            onRuntimeModeChange={handleRuntimeModeChange}
          />
        </div>
      </>
    </>
  );
}
