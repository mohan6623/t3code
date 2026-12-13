import { useGT } from "gt-react";
import {
  EllipsisIcon,
  PlusIcon,
  SquareSplitHorizontalIcon,
  SquareSplitVerticalIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "~/components/ui/menu";
import { PanelTabCloseButton } from "~/components/ui/panel-tab-close-button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { MAX_TERMINALS_PER_GROUP, type ThreadTerminalGroup } from "~/types";

interface TerminalShortcutLabels {
  readonly split?: string | undefined;
  readonly splitVertical?: string | undefined;
  readonly new?: string | undefined;
  readonly close?: string | undefined;
}

// Fork: one quiet strip of tabs, matching the right panel's, replaces upstream's boxed
// button group and terminal list. Splitting lives in the menu, with its shortcuts.
export function TerminalTabStrip({
  groups,
  activeGroupIndex,
  activeTerminalId,
  labelById,
  shortcuts,
  canOperate,
  canSplit,
  onActivate,
  onClose,
  onNew,
  onSplit,
  onSplitVertical,
}: {
  groups: readonly ThreadTerminalGroup[];
  activeGroupIndex: number;
  activeTerminalId: string;
  labelById: ReadonlyMap<string, string>;
  shortcuts: TerminalShortcutLabels;
  canOperate: boolean;
  canSplit: boolean;
  onActivate: (terminalId: string) => void;
  onClose: (terminalIds: readonly string[]) => void;
  onNew: () => void;
  onSplit: () => void;
  onSplitVertical: () => void;
}) {
  const gt = useGT();
  const newLabel = shortcuts.new
    ? gt`New Terminal (${{ shortcut: shortcuts.new }})`
    : gt`New Terminal`;
  return (
    // Touch raises the strip over the drawer's taller resize handle.
    <div className="flex h-9 shrink-0 items-center gap-1 bg-(--terminal-background) px-2 any-pointer-coarse:relative any-pointer-coarse:z-30">
      <div className="flex min-w-0 items-center gap-1">
        {groups.map((group, index) => (
          <TerminalTab
            key={group.id}
            group={group}
            active={index === activeGroupIndex}
            activeTerminalId={activeTerminalId}
            labelById={labelById}
            closeShortcut={shortcuts.close}
            canOperate={canOperate}
            onActivate={onActivate}
            onClose={onClose}
          />
        ))}
      </div>
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={newLabel}
            disabled={!canOperate}
            onClick={onNew}
          >
            <PlusIcon />
          </Button>
        }
        label={newLabel}
      />
      <div className="ms-auto">
        <TerminalActionsMenu
          shortcuts={shortcuts}
          canOperate={canOperate}
          canSplit={canSplit}
          onClose={() => onClose([activeTerminalId])}
          onSplit={onSplit}
          onSplitVertical={onSplitVertical}
        />
      </div>
    </div>
  );
}

function TerminalTab({
  group,
  active,
  activeTerminalId,
  labelById,
  closeShortcut,
  canOperate,
  onActivate,
  onClose,
}: {
  group: ThreadTerminalGroup;
  active: boolean;
  activeTerminalId: string;
  labelById: ReadonlyMap<string, string>;
  closeShortcut: string | undefined;
  canOperate: boolean;
  onActivate: (terminalId: string) => void;
  onClose: (terminalIds: readonly string[]) => void;
}) {
  const gt = useGT();
  const split = group.terminalIds.length > 1;
  const shownId = active ? activeTerminalId : (group.terminalIds[0] ?? activeTerminalId);
  const label = labelById.get(shownId) ?? gt`Terminal`;
  const closeLabel =
    active && !split && closeShortcut
      ? gt`Close ${{ terminal: label }} (${{ shortcut: closeShortcut }})`
      : gt`Close ${{ terminal: label }}`;
  const Icon = !split
    ? TerminalIcon
    : group.splitDirection === "vertical"
      ? SquareSplitVerticalIcon
      : SquareSplitHorizontalIcon;
  return (
    <div
      className={cn(
        "group/tab relative isolate flex h-6 min-w-12 max-w-44 cursor-pointer items-center gap-1 rounded-md pr-2 pl-1.5 text-xs",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
      onAuxClick={(event) => {
        if (event.button === 1 && canOperate) onClose(group.terminalIds);
      }}
    >
      {canOperate ? (
        <PanelTabCloseButton
          label={closeLabel}
          tooltip={closeLabel}
          onClick={() => onClose(group.terminalIds)}
        >
          <Icon className="size-3" />
        </PanelTabCloseButton>
      ) : (
        <Icon className="size-3 shrink-0" />
      )}
      <button
        type="button"
        aria-pressed={active}
        className="flex min-w-0 cursor-pointer items-center gap-1.5 before:absolute before:inset-0 before:-z-10 before:rounded-md"
        onClick={() => onActivate(shownId)}
      >
        <span className="truncate">{label}</span>
        {split ? (
          <span className="text-2xs tabular-nums opacity-60">{group.terminalIds.length}</span>
        ) : null}
      </button>
    </div>
  );
}

function TerminalActionsMenu({
  shortcuts,
  canOperate,
  canSplit,
  onClose,
  onSplit,
  onSplitVertical,
}: {
  shortcuts: TerminalShortcutLabels;
  canOperate: boolean;
  canSplit: boolean;
  onClose: () => void;
  onSplit: () => void;
  onSplitVertical: () => void;
}) {
  const gt = useGT();
  // A chosen action moves focus to a terminal itself; only a dismissed menu returns it here.
  const acted = useRef(false);
  const run = (action: () => void) => () => {
    acted.current = true;
    action();
  };
  return (
    <Menu
      onOpenChange={(open) => {
        if (open) acted.current = false;
      }}
    >
      <MenuTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Terminal actions`}
            disabled={!canOperate}
          />
        }
      >
        <EllipsisIcon />
      </MenuTrigger>
      <MenuPopup align="end" finalFocus={() => !acted.current}>
        <MenuItem disabled={!canSplit} onClick={run(onSplit)}>
          <SquareSplitHorizontalIcon />
          {canSplit
            ? gt`Split Terminal Horizontally`
            : gt`Split Terminal Horizontally (max ${{ max: MAX_TERMINALS_PER_GROUP }} per group)`}
          {canSplit && shortcuts.split ? <MenuShortcut>{shortcuts.split}</MenuShortcut> : null}
        </MenuItem>
        <MenuItem disabled={!canSplit} onClick={run(onSplitVertical)}>
          <SquareSplitVerticalIcon />
          {canSplit
            ? gt`Split Terminal Vertically`
            : gt`Split Terminal Vertically (max ${{ max: MAX_TERMINALS_PER_GROUP }} per group)`}
          {canSplit && shortcuts.splitVertical ? (
            <MenuShortcut>{shortcuts.splitVertical}</MenuShortcut>
          ) : null}
        </MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={run(onClose)}>
          <Trash2Icon />
          {gt`Close Terminal`}
          {shortcuts.close ? <MenuShortcut>{shortcuts.close}</MenuShortcut> : null}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** Names one side of a split, so each can be told apart and closed on its own. */
export function TerminalPaneHeader({
  label,
  active,
  canOperate,
  onClose,
}: {
  label: string;
  active: boolean;
  canOperate: boolean;
  onClose: () => void;
}) {
  const gt = useGT();
  return (
    <div
      className={cn(
        "flex h-7 shrink-0 items-center gap-2 pr-1.5 pl-3 text-2xs",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5 shrink-0 rounded-full", active ? "bg-primary" : "bg-border")}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {canOperate ? (
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={gt`Close ${{ terminal: label }}`}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}
