import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2PendingBackgroundTask,
  OrchestrationV2RemoteTaskChild,
} from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { PendingBackgroundWorkItem } from "@t3tools/client-runtime/state/thread-execution";
import { formatDuration } from "@t3tools/shared/orchestrationTiming";
import { isPullRequestWatchTask } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import {
  BotIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  RadarIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react";
import { useState } from "react";

import { useNowSecond } from "~/hooks/useNowSecond";
import { useSideThreadTrigger } from "~/hooks/useSideThreadTrigger";
import { usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useChildThreadInputs } from "~/state/entities";
import { useLinkedThreadOpener } from "~/state/linkedThreadView";
import { textDirection } from "~/textDirection";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { CommandOutputPanel, useCommandOutputStreaming } from "./CommandOutputPanel";
import { ShellCommandText } from "./ShellCommandBlock";
import { WatchedPullRequests } from "./WatchedPullRequests";

const MONO =
  "font-mono text-(length:--font-size-code,var(--text-2xs)) leading-relaxed whitespace-pre-wrap break-words select-text";

type WorkKind = PendingBackgroundWorkItem["kind"];

const KIND_ICON: Record<WorkKind, typeof BotIcon> = {
  command: SquareTerminalIcon,
  monitor: RadarIcon,
  subagent: BotIcon,
  background_task: SquareTerminalIcon,
};

/** List order and group names, as in Claude Code's background tasks dialog. */
const GROUPS: ReadonlyArray<{ readonly kind: WorkKind; readonly title: string | Msg }> = [
  { kind: "command", title: msg({ context: "background shell commands" })`Shells` },
  { kind: "monitor", title: msg({ context: "background watcher tasks" })`Monitors` },
  { kind: "subagent", title: msg({ context: "background subagents" })`Agents` },
  { kind: "background_task", title: msg({ context: "other background tasks" })`Other` },
];

const KIND_NAME: Record<WorkKind, string | Msg> = {
  command: msg({ context: "kind of background work" })`Shell`,
  monitor: msg({ context: "kind of background work" })`Monitor`,
  subagent: msg({ context: "kind of background work" })`Agent`,
  background_task: msg({ context: "kind of background work" })`Task`,
};

function taskTurnItem(
  taskId: string,
  task: OrchestrationV2PendingBackgroundTask | undefined,
  turnItems: ThreadStructure["turnItems"],
) {
  return turnItems.findLast((candidate) =>
    task?.itemId === undefined
      ? (candidate.nativeItemRef?.nativeId || candidate.id) === (task?.nativeItemId ?? taskId)
      : candidate.id === task.itemId,
  );
}

/** Fills a task's command and live output from its turn item when the task itself lacks them. */
function withTurnItemDetails(
  item: PendingBackgroundWorkItem,
  task: OrchestrationV2PendingBackgroundTask | undefined,
  turnItems: ThreadStructure["turnItems"],
  threadId: ThreadId,
): PendingBackgroundWorkItem {
  if (item.kind === "subagent" || (item.command && item.output)) return item;
  const turnItem = taskTurnItem(item.taskId, task, turnItems);
  const commandItem = turnItem?.type === "command_execution" ? turnItem : undefined;
  const outputItemId = task?.itemId ?? commandItem?.id;
  return {
    ...item,
    command: item.command ?? task?.command ?? commandItem?.input,
    output:
      item.output ??
      (outputItemId !== undefined && turnItem?.status === "running"
        ? { threadId: task?.sourceThreadId ?? turnItem.threadId ?? threadId, itemId: outputItemId }
        : undefined),
  };
}

/** Whole seconds, ticking; mounted only inside the open popover. */
function RunningFor(props: { readonly environmentId: EnvironmentId; readonly startedAt: number }) {
  const now = toServerClock(props.environmentId, useNowSecond());
  const elapsed = Math.floor((now - props.startedAt) / 1_000) * 1_000;
  return <>{formatDuration(Math.max(1_000, elapsed))}</>;
}

function RunningDot() {
  return (
    <span aria-hidden className="relative flex size-1.5 shrink-0">
      <span className="absolute inline-flex size-full motion-safe:animate-status-ping rounded-full bg-success/60" />
      <span className="relative inline-flex size-1.5 rounded-full bg-success" />
    </span>
  );
}

function RemoteSubagentOpenButton(props: {
  readonly parentRef: ScopedThreadRef;
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
  readonly title: string;
  readonly onOpened: () => void;
}) {
  const opener = useLinkedThreadOpener(props.parentRef, props.remoteChild, props.title);
  const trigger = useSideThreadTrigger();
  if (!opener) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      {...trigger(
        (intent) => {
          props.onOpened();
          opener.open(intent);
        },
        { panel: opener.mode === "linked" },
      )}
    >
      <T>Open subagent</T>
    </Button>
  );
}

/**
 * Fork: what the "Running ..." strip is running. Like Claude Code's
 * background tasks dialog, it lists the work grouped by kind, one line each;
 * choosing a line shows its command and live output, or opens its subagent.
 */
export function BackgroundWorkDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly items: ReadonlyArray<PendingBackgroundWorkItem>;
  readonly tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask>;
  readonly turnItems: ThreadStructure["turnItems"];
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const parentRef = scopeThreadRef(props.environmentId, props.threadId);
  // Watched pull requests list as pull requests, not as tasks.
  const watches = props.tasks.filter(isPullRequestWatchTask);
  const items = props.items.filter(
    (item) => !watches.some((watch) => watch.taskId === item.taskId),
  );
  const requests = useChildThreadInputs(open ? parentRef : null);
  // A single task needs no list: show it straight away.
  const onlyItem = items.length === 1 && watches.length === 0 ? items[0] : undefined;
  const picked = onlyItem ?? items.find((item) => item.taskId === selectedTaskId);
  const pickedTask = props.tasks.find((task) => task.taskId === picked?.taskId);
  const selected =
    picked === undefined
      ? undefined
      : withTurnItemDetails(picked, pickedTask, props.turnItems, props.threadId);
  const subagentItem =
    picked?.kind === "subagent"
      ? taskTurnItem(picked.taskId, pickedTask, props.turnItems)
      : undefined;
  const remoteChild = subagentItem?.type === "subagent" ? subagentItem.remoteChild : undefined;
  const childRequest = requests.find(
    (child) =>
      child.environmentId === (remoteChild?.environmentId ?? props.environmentId) &&
      child.id === (remoteChild?.threadId ?? picked?.childThreadId),
  );
  const close = () => {
    setOpen(false);
    setSelectedTaskId(null);
  };

  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <PopoverTrigger
        render={<Button size="icon-xs" variant="ghost" aria-label={gt`Show what is running`} />}
      >
        <EyeIcon />
      </PopoverTrigger>
      <PopoverPopup
        aria-label={gt`Background tasks`}
        side="top"
        align="end"
        className="w-[min(36rem,calc(100vw-2rem))]"
      >
        {selected ? (
          <BackgroundWorkItemDetails
            environmentId={props.environmentId}
            item={selected}
            items={items}
            pendingInput={
              childRequest === undefined
                ? undefined
                : childRequest.hasPendingApprovals
                  ? "approval"
                  : "question"
            }
            onBack={onlyItem ? undefined : () => setSelectedTaskId(null)}
            onOpenThread={(threadId, environmentId, intent) => {
              close();
              props.onOpenThread(threadId, environmentId, intent);
            }}
            parentRef={parentRef}
            remoteChild={remoteChild}
            onRemoteOpened={close}
          />
        ) : (
          <>
            <BackgroundWorkList
              environmentId={props.environmentId}
              items={items}
              onSelect={setSelectedTaskId}
            />
            {watches.length > 0 ? (
              <WatchedPullRequests threadRef={parentRef} tasks={watches} onClose={close} />
            ) : null}
          </>
        )}
      </PopoverPopup>
    </Popover>
  );
}

function BackgroundWorkList(props: {
  readonly environmentId: EnvironmentId;
  readonly items: ReadonlyArray<PendingBackgroundWorkItem>;
  readonly onSelect: (taskId: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  if (props.items.length === 0) return null;
  return (
    <div className="text-xs">
      <div className="mb-2 font-medium">
        {gt`Background tasks · ${{ count: props.items.length }} running`}
      </div>
      <div
        aria-keyshortcuts="Space Shift+Space"
        className="max-h-[60vh] space-y-2.5 overflow-y-auto"
      >
        {GROUPS.map((group) => {
          const items = props.items.filter((item) => item.kind === group.kind);
          if (items.length === 0) return null;
          const Icon = KIND_ICON[group.kind];
          return (
            <section key={group.kind}>
              <div className="mb-1 px-2 text-muted-foreground">
                {gt`${{ group: m(group.title) }} (${{ count: items.length }})`}
              </div>
              <ul>
                {items.map((item) => (
                  <li key={item.taskId}>
                    <button
                      type="button"
                      className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      onClick={() => props.onSelect(item.taskId)}
                    >
                      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span dir={textDirection(item.label)} className="block truncate text-left">
                          {item.label}
                        </span>
                        {item.command && item.command !== item.label ? (
                          <span className="block truncate font-mono text-2xs text-muted-foreground">
                            {item.command}
                          </span>
                        ) : null}
                      </span>
                      {item.startedAt === undefined ? null : (
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          <RunningFor
                            environmentId={props.environmentId}
                            startedAt={item.startedAt}
                          />
                        </span>
                      )}
                      <RunningDot />
                      <ChevronRightIcon
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function BackgroundWorkItemDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly item: PendingBackgroundWorkItem;
  readonly items: ReadonlyArray<PendingBackgroundWorkItem>;
  /** The subagent waits on the user for an approval or an answer. */
  readonly pendingInput: "approval" | "question" | undefined;
  readonly onBack: (() => void) | undefined;
  readonly onOpenThread: (
    threadId: ThreadId,
    environmentId?: EnvironmentId,
    intent?: SideThreadOpenIntent,
  ) => void;
  readonly parentRef: ScopedThreadRef;
  readonly remoteChild: OrchestrationV2RemoteTaskChild | undefined;
  readonly onRemoteOpened: () => void;
}) {
  const { item } = props;
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const m = useMessages();
  const streamsOutput = useCommandOutputStreaming(props.environmentId);
  const Icon = KIND_ICON[item.kind];
  const childThreadId = item.childThreadId;
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const parent =
    item.parentTaskId === undefined
      ? undefined
      : (props.items.find((other) => other.taskId === item.parentTaskId)?.label ?? gt`A subagent`);
  return (
    <div className="min-w-0 space-y-2.5 text-xs">
      <div className="flex min-w-0 items-center gap-1.5 font-medium">
        {props.onBack ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Back to background tasks`}
            className="-ms-1"
            onClick={props.onBack}
          >
            <ChevronLeftIcon />
          </Button>
        ) : (
          <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="truncate">{item.label}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">
          <T context="kind of background work">Type</T>
        </dt>
        <dd>{m(KIND_NAME[item.kind])}</dd>
        <dt className="text-muted-foreground">
          <T>Status</T>
        </dt>
        <dd className="flex items-center gap-1.5">
          <RunningDot />
          <T context="status of background work">Running</T>
          {item.startedAt === undefined ? null : (
            <span className="text-muted-foreground tabular-nums">
              <T>
                for{" "}
                <Var>
                  <RunningFor environmentId={props.environmentId} startedAt={item.startedAt} />
                </Var>{" "}
                · since{" "}
                <Var>
                  {formatDayAwareTimestamp(new Date(item.startedAt).toISOString(), timestampFormat)}
                </Var>
              </T>
            </span>
          )}
        </dd>
        {item.kind === "subagent" ? null : (
          <>
            <dt className="text-muted-foreground">
              <T context="the agent that started background work">Agent</T>
            </dt>
            <dd>{item.awaited ? gt`Waits for it to finish` : gt`Carries on without it`}</dd>
          </>
        )}
        {parent === undefined ? null : (
          <>
            <dt className="text-muted-foreground">
              <T>Started by</T>
            </dt>
            <dd className="min-w-0 truncate">{parent}</dd>
          </>
        )}
      </dl>
      {item.command ? (
        <div className="space-y-1">
          <div className="text-muted-foreground">
            <T context="a background shell command">Command</T>
          </div>
          <div className={cn(MONO, "rounded-md bg-muted/40 px-2 py-1.5")}>
            <ShellCommandText command={item.command} />
          </div>
        </div>
      ) : null}
      {item.output && streamsOutput ? (
        <div className="space-y-1">
          <div className="text-muted-foreground">
            <T context="a command's output">Output</T>
          </div>
          <div className={cn(MONO, "rounded-md bg-muted/20 px-2 py-1.5")}>
            <CommandOutputPanel
              environmentId={props.environmentId}
              threadId={item.output.threadId}
              itemId={item.output.itemId}
            />
          </div>
        </div>
      ) : null}
      {childThreadId !== undefined ? (
        <Button
          size="xs"
          variant="outline"
          {...trigger((intent) => props.onOpenThread(childThreadId, undefined, intent))}
        >
          {props.pendingInput === "approval" ? (
            <T>Open approval</T>
          ) : props.pendingInput === "question" ? (
            <T>Open question</T>
          ) : (
            <T>Open subagent</T>
          )}
        </Button>
      ) : props.remoteChild ? (
        <RemoteSubagentOpenButton
          parentRef={props.parentRef}
          remoteChild={props.remoteChild}
          title={item.label}
          onOpened={props.onRemoteOpened}
        />
      ) : null}
      {childThreadId === undefined && !props.remoteChild && !item.command && !item.output ? (
        <div className="text-muted-foreground">
          <T>No details for this one.</T>
        </div>
      ) : null}
    </div>
  );
}
