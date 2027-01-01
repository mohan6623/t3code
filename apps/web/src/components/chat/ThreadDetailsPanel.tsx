import { isRootWorkspaceRepository, type VcsRepository } from "@t3tools/contracts/git";
import type { EditorId } from "@t3tools/contracts/editor";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectScript } from "@t3tools/contracts/project";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { joinWorkspaceRepositoryPath } from "@t3tools/shared/path";
import * as Schema from "effect/Schema";

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";

import type { ComposerThreadTarget, DraftId } from "../../composerDraftStore";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useT3ProjectFileState } from "../../hooks/useT3ProjectFileScripts";
import { useEnvironmentQuery } from "../../state/query";
import { vcsEnvironment } from "../../state/vcs";
import { type EnvMode, type EnvironmentOption } from "../BranchToolbar.logic";
import { BranchToolbar } from "../BranchToolbar";
import { BranchToolbarBranchSelector } from "../BranchToolbarBranchSelector";
import BaseGitActionsControl from "../GitActionsControl";
import ProjectScriptsControl, { type ProjectScriptActionResult } from "../ProjectScriptsControl";
import { T } from "gt-react";
import { memo, useState, type ComponentProps, type ReactNode } from "react";
import { DiffStatLabel } from "./DiffStatLabel";
import { ThreadDetailsCard } from "./ThreadDetailsCard";
import { OpenInPicker } from "./OpenInPicker";
import { ThreadDetailsMachineLoad } from "./ThreadDetailsMachineLoad";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { ThreadAutomationsPanel } from "./ThreadAutomationsPanel";
import { ThreadRelationshipsPanel } from "./ThreadRelationshipsControl";
import { ThreadRepositorySections } from "./ThreadRepositorySections";
import { ThreadServersPanel } from "./ThreadServersPanel";
import {
  ThreadDetailsContext,
  ThreadDetailsUsage,
  type ThreadDetailsUsageInput,
} from "./ThreadDetailsUsage";
import { ThreadDetailsTasks } from "./ThreadDetailsTasks";
import type { TaskListPlan } from "../../session-logic";
import { ThreadDetailsItemsMenuItems } from "./ThreadDetailsItemsMenu";
import {
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  THREAD_DETAILS_ITEMS,
  type ThreadDetailsBlockId,
} from "./threadDetailsItems";
import { ThreadDetailsBlocks } from "./ThreadDetailsBlocks";
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { useClientSettings } from "../../hooks/useSettings";
import { useProject } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { filesystemEnvironment } from "../../state/filesystem";
import { ThreadDetailsThreadIssueRows } from "./ThreadDetailsIssueRows";
import { ThreadDetailsThreadPrRows } from "./ThreadDetailsPrRows";
import { shortcutLabelForCommand } from "../../keybindings";
import { cn } from "../../lib/utils";
import { SlidersHorizontalIcon } from "lucide-react";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./threadDetailsPanelStyles";
import { Menu, MenuPopup } from "../ui/menu";

/**
 * Fork: binds a repository's path to the panel's open-changes handler with a stable
 * callback. An inline closure is new on every ChatView render, which re-rendered the
 * whole source control row on each scroll and stream update.
 */
const RepositoryGitActionsControl = memo(function RepositoryGitActionsControl({
  repositoryPath,
  onOpenRepositoryChanges,
  ...props
}: Omit<ComponentProps<typeof BaseGitActionsControl>, "onOpenChanges"> & {
  repositoryPath: string | undefined;
  onOpenRepositoryChanges: ThreadDetailsPanelProps["onOpenChanges"];
}) {
  const onOpenChanges = useStableCallback(
    (trackedPath: string | null, scope: "branch" | "unstaged") =>
      onOpenRepositoryChanges?.(trackedPath, scope, repositoryPath),
  );
  return (
    <BaseGitActionsControl {...props} {...(onOpenRepositoryChanges ? { onOpenChanges } : {})} />
  );
});

// Fork: repository sections start closed. Each thread keeps the ones you
// opened, keyed by environment, thread and repository path.
const EXPANDED_REPOSITORIES_KEY = "t3code:thread-details:expanded-repositories";
const ExpandedRepositoriesSchema = Schema.Record(Schema.String, Schema.Boolean);
/** Oldest entries go first once the record grows past this. */
const EXPANDED_REPOSITORIES_LIMIT = 300;

/** A child repository's branch row checks out in place, so it never starts from origin. */
const ignoreStartFromOrigin = () => {};

/** Keeps a collapsed repository's changes visible in its heading. */
function RepositoryChangesStat(props: { environmentId: EnvironmentId; cwd: string }) {
  const { data: status } = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId: props.environmentId, input: { cwd: props.cwd } }),
  );
  const totals = status?.branchChanges ?? status?.workingTree;
  if (!totals || (totals.insertions === 0 && totals.deletions === 0)) return null;
  return (
    <DiffStatLabel
      layout="inline"
      className="text-2xs"
      additions={totals.insertions}
      deletions={totals.deletions}
    />
  );
}

interface ThreadDetailsPanelProps extends Pick<
  ComponentProps<typeof ThreadDetailsCard>,
  "anchor" | "handle"
> {
  forceNewWorktree?: boolean;
  environmentId: EnvironmentId;
  threadId: ThreadId;
  projectId: ProjectId;
  worktreePath: string | null;
  isServerThread: boolean;
  draftId?: DraftId;
  composerDraftTarget: ComposerThreadTarget;
  activeProjectName: string | undefined;
  activeProjectScripts: ReadonlyArray<ProjectScript> | undefined;
  preferredScriptId: string | null;
  keybindings: ResolvedKeybindingsConfig;
  availableEditors: ReadonlyArray<EditorId>;
  showOpenInPicker: boolean;
  openInShortcutEnabled: boolean;
  gitCwd: string | null;
  workspaceMutationId: string | null;
  isGitRepo: boolean;
  /** Repositories of a multi-repo workspace; each gets its own source control. */
  workspaceRepositories: ReadonlyArray<VcsRepository>;
  /** False when no worktree can come from this folder, so it offers no workspace modes. */
  offersWorkspaceModes: boolean;
  envLocked: boolean;
  machineLocked?: boolean;
  availableEnvironments: readonly EnvironmentOption[];
  autoEnvironmentLabel?: string | undefined;
  onAutoEnvironment?: (() => void) | undefined;
  onEnvironmentChange?: (environmentId: EnvironmentId) => void;
  onEnvModeChange: (mode: EnvMode) => void;
  envMode: EnvMode;
  activeThreadBranchOverride?: string | null;
  onActiveThreadBranchOverrideChange?: (branch: string | null) => void;
  startFromOrigin: boolean;
  onStartFromOriginChange: (startFromOrigin: boolean) => void;
  onCheckoutPullRequestRequest?: (reference: string) => void;
  onComposerFocusRequest: () => void;
  /** Fork: `workspaceRepositoryPath` names the repository of a multi-repo workspace to show. */
  onOpenChanges?: (
    repositoryPath: string | null,
    scope: "branch" | "unstaged",
    workspaceRepositoryPath?: string,
  ) => void;
  onRunProjectScript: (script: ProjectScript) => void;
  onAddProjectScript: ComponentProps<typeof ProjectScriptsControl>["onAddScript"];
  onUpdateProjectScript: ComponentProps<typeof ProjectScriptsControl>["onUpdateScript"];
  onDeleteProjectScript: (scriptId: string) => Promise<ProjectScriptActionResult>;
  usage: ThreadDetailsUsageInput;
  taskList: TaskListPlan | null;
  /** Fork: compacts the thread's context; absent when the card shows another thread. */
  onCompactContext?: (() => void) | undefined;
  compactDisabledReason?: string | null;
}

const scratchWorkspaceRootAtomFamily = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): string | null | undefined => {
    const config = get(serverEnvironment.configValueAtom(environmentId));
    return config == null ? undefined : (config.scratchWorkspaceRoot ?? null);
  }).pipe(Atom.withLabel(`web-scratch-workspace-root:${environmentId}`)),
);

export function ThreadDetailsPanel(props: ThreadDetailsPanelProps) {
  const visible = useClientSettings(resolveThreadDetailsVisibility);
  const order = useClientSettings(resolveThreadDetailsOrder);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const t3File = useT3ProjectFileState(
    props.environmentId,
    props.activeProjectScripts && visible.scripts ? props.gitCwd : null,
  );
  const activeThreadRef = { environmentId: props.environmentId, threadId: props.threadId };
  // A root repository is the thread's own checkout, so it keeps the single-repository section.
  const rootRepository = props.workspaceRepositories.find(isRootWorkspaceRepository);
  const nestedRepositories = props.workspaceRepositories.filter(
    (repository) => !isRootWorkspaceRepository(repository),
  );
  const [expandedRepositories, setExpandedRepositories] = useLocalStorage(
    EXPANDED_REPOSITORIES_KEY,
    {},
    ExpandedRepositoriesSchema,
  );
  const repositorySectionProps = (gitCwd: string, repository: VcsRepository) => {
    const cwd = joinWorkspaceRepositoryPath(gitCwd, repository.relativePath);
    const key = `${props.environmentId}:${props.threadId}:${repository.relativePath}`;
    const collapsed = expandedRepositories[key] !== true;
    return {
      collapsed,
      onCollapsedChange: (nextCollapsed: boolean) =>
        setExpandedRepositories((current) => {
          const next = { ...current };
          delete next[key];
          if (!nextCollapsed) next[key] = true;
          const keys = Object.keys(next);
          for (const old of keys.slice(0, Math.max(0, keys.length - EXPANDED_REPOSITORIES_LIMIT))) {
            delete next[old];
          }
          return next;
        }),
      ...(collapsed
        ? { actions: <RepositoryChangesStat environmentId={props.environmentId} cwd={cwd} /> }
        : {}),
    };
  };
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  const scratchWorkspaceRoot = useAtomValue(scratchWorkspaceRootAtomFamily(props.environmentId));
  const tracksFolders = (project?.trackedFolders?.length ?? 0) > 0;
  // A worktree thread reaches tracked repositories only through its own task folder.
  const taskFolderQuery = useEnvironmentQuery(
    // Asked whatever the project tracks now: a thread keeps its task folder when that changes.
    props.isServerThread && props.worktreePath !== null
      ? filesystemEnvironment.taskFolder({
          environmentId: props.environmentId,
          input: { worktreePath: props.worktreePath },
        })
      : null,
  );
  const taskFolder = taskFolderQuery.data?.taskFolder ?? null;
  // A task folder's plain project directory can sit inside someone else's repository.
  const folderIsRepo = props.isGitRepo && taskFolder?.projectIsWorktree !== false;
  // A No project thread's folder sits inside the shared scratch root, so it must never get git.
  // Until the config and project load, a No project thread looks like any other folder.
  const offersGit =
    props.gitCwd !== null &&
    scratchWorkspaceRoot !== undefined &&
    project !== null &&
    !isScratchProject(project, scratchWorkspaceRoot);
  // Until its new worktree exists, `gitCwd` is the project's checkout, whose changes it won't get.
  const awaitsNewWorktree =
    props.offersWorkspaceModes &&
    (props.forceNewWorktree || (props.envMode === "worktree" && props.worktreePath === null));
  const showChanges = visible.changes && !awaitsNewWorktree;
  const branchToolbarProps = {
    showGitControls: folderIsRepo,
    environmentId: props.environmentId,
    threadId: props.threadId,
    projectId: props.projectId,
    worktreePath: props.worktreePath,
    isServerThread: props.isServerThread,
    ...(props.draftId ? { draftId: props.draftId } : {}),
    onEnvModeChange: props.onEnvModeChange,
    startFromOrigin: props.startFromOrigin,
    onStartFromOriginChange: props.onStartFromOriginChange,
    envMode: props.envMode,
    ...(props.activeThreadBranchOverride !== undefined
      ? { activeThreadBranchOverride: props.activeThreadBranchOverride }
      : {}),
    ...(props.onActiveThreadBranchOverrideChange
      ? { onActiveThreadBranchOverrideChange: props.onActiveThreadBranchOverrideChange }
      : {}),
    envLocked: props.envLocked,
    machineLocked: props.machineLocked ?? props.envLocked,
    forceNewWorktree: props.forceNewWorktree ?? false,
    onComposerFocusRequest: props.onComposerFocusRequest,
    composerTarget: props.composerDraftTarget,
    ...(props.onCheckoutPullRequestRequest
      ? { onCheckoutPullRequestRequest: props.onCheckoutPullRequestRequest }
      : {}),
  };

  return (
    <ThreadDetailsCard
      threadRef={{ environmentId: props.environmentId, threadId: props.threadId }}
      anchor={props.anchor}
      handle={props.handle}
      contentKey={`${order.join()}:${THREAD_DETAILS_ITEMS.filter((item) => visible[item.id])
        .map((item) => item.id)
        .join()}:${showChanges}`}
      onContextMenu={(event) => {
        // Popups the card opens bubble here through React; they, fields, links, and selected text
        // keep their own menus.
        const target = event.target;
        const selection = event.currentTarget.ownerDocument.getSelection();
        if (
          !(target instanceof Element) ||
          !event.currentTarget.contains(target) ||
          target.closest("input, textarea, [contenteditable], a[href]") ||
          (selection &&
            !selection.isCollapsed &&
            (event.currentTarget.contains(selection.anchorNode) ||
              event.currentTarget.contains(selection.focusNode)))
        )
          return;
        event.preventDefault();
        setMenuPosition({ x: event.clientX, y: event.clientY });
      }}
    >
      {(density) => {
        // Section flags follow the rows that will render, so no empty section steals the divider rule.
        const show = {
          environment: visible.environment,
          workspace: visible.workspace,
          openIn: visible.openIn && props.showOpenInPicker,
          scripts: visible.scripts && props.activeProjectScripts !== undefined,
          branch: offersGit && folderIsRepo && visible.branch,
          // Without a branch selector, linked pull requests and issues still need somewhere to show.
          pullRequests: !(offersGit && folderIsRepo) && visible.branch,
          // A plain folder that tracks repositories is not asked to become one itself.
          git:
            offersGit &&
            props.activeProjectName !== undefined &&
            (folderIsRepo || (!tracksFolders && taskFolder === null)) &&
            (visible.gitActions || (showChanges && folderIsRepo)),
          // Also for a project that tracks nothing: a thread can change a submodule.
          repositories: offersGit && density !== "essential" && visible.repositories,
          // Fork: each nested repository of a multi-repo workspace gets its own section.
          nestedRepositories:
            offersGit &&
            props.gitCwd !== null &&
            props.activeProjectName !== undefined &&
            nestedRepositories.length > 0 &&
            (visible.gitActions || showChanges),
        };
        // Fork: a multi-repo folder that is no repository itself shows only its repositories' rows.
        const rootRepositoryShown =
          props.workspaceRepositories.length === 0 || rootRepository !== undefined;
        const runContextProps = {
          layout: "panel",
          availableEnvironments: props.availableEnvironments,
          ...(props.onEnvironmentChange ? { onEnvironmentChange: props.onEnvironmentChange } : {}),
          autoEnvironmentLabel: props.autoEnvironmentLabel,
          onAutoEnvironment: props.onAutoEnvironment,
          ...branchToolbarProps,
          // Workspace modes follow the composer's rule, not this folder's own status.
          showGitControls: props.offersWorkspaceModes,
        } satisfies ComponentProps<typeof BranchToolbar>;
        const blocks: Record<ThreadDetailsBlockId, ReactNode> = {
          environment: show.environment ? (
            <BranchToolbar
              {...runContextProps}
              panelSection="machine"
              badgeWorkspaceMode={!show.workspace}
            />
          ) : null,
          workspace: show.workspace ? (
            <BranchToolbar
              {...runContextProps}
              panelSection="workspace"
              machineRowHidden={!show.environment}
            />
          ) : null,
          openIn: show.openIn ? (
            <OpenInPicker
              openFavoriteEditorShortcutLabel={shortcutLabelForCommand(
                props.keybindings,
                "editor.openFavorite",
              )}
              environmentId={props.environmentId}
              availableEditors={props.availableEditors}
              openInCwd={props.gitCwd}
              enableShortcut={props.openInShortcutEnabled}
              displayMode="panel"
            />
          ) : null,
          scripts:
            show.scripts && props.activeProjectScripts ? (
              <ProjectScriptsControl
                environmentId={props.environmentId}
                displayMode="panel"
                scripts={props.activeProjectScripts}
                fileScripts={t3File.scripts}
                onActionsMenuOpen={t3File.refresh}
                preferredScriptId={props.preferredScriptId}
                onRunScript={props.onRunProjectScript}
                onAddScript={props.onAddProjectScript}
                onUpdateScript={props.onUpdateProjectScript}
                onDeleteScript={props.onDeleteProjectScript}
              />
            ) : null,
          branch:
            (show.branch && rootRepositoryShown) || show.pullRequests ? (
              <>
                {show.branch && rootRepositoryShown ? (
                  <BranchToolbar layout="panel" panelSection="branch" {...branchToolbarProps} />
                ) : null}
                {show.pullRequests ? (
                  <>
                    <ThreadDetailsThreadPrRows
                      threadRef={activeThreadRef}
                      project={project}
                      composerTarget={props.composerDraftTarget}
                    />
                    <ThreadDetailsThreadIssueRows threadRef={activeThreadRef} />
                  </>
                ) : null}
              </>
            ) : null,
          git:
            show.git && rootRepositoryShown && props.gitCwd ? (
              <RepositoryGitActionsControl
                compact={density !== "full"}
                showActions={visible.gitActions}
                showChanges={showChanges}
                gitCwd={props.gitCwd}
                name={props.activeProjectName ?? ""}
                workspaceMutationId={props.workspaceMutationId}
                activeThreadRef={activeThreadRef}
                {...(props.draftId ? { draftId: props.draftId } : {})}
                repositoryPath={rootRepository?.relativePath}
                onOpenRepositoryChanges={props.onOpenChanges}
              />
            ) : null,
          repositories: show.repositories ? (
            <ThreadRepositorySections
              environmentId={props.environmentId}
              threadId={props.threadId}
              projectId={props.projectId}
              isServerThread={props.isServerThread}
              threadCwd={props.gitCwd}
              taskFolder={taskFolder}
              reachesTracked={props.worktreePath === null ? tracksFolders : taskFolder !== null}
              onTaskFolderChange={taskFolderQuery.refresh}
              explainsEmpty={!folderIsRepo}
              workspaceMutationId={props.workspaceMutationId}
              onOpenChanges={showChanges ? props.onOpenChanges : undefined}
              showActions={visible.gitActions}
            />
          ) : null,
          nestedRepositories:
            show.nestedRepositories && props.gitCwd ? (
              <>
                {nestedRepositories.map((repository) => {
                  const repositoryCwd = joinWorkspaceRepositoryPath(
                    props.gitCwd!,
                    repository.relativePath,
                  );
                  return (
                    <ThreadDetailsSection
                      key={repository.relativePath}
                      headingId={`thread-details-repository-${repository.relativePath.replaceAll("/", "-")}`}
                      title={repository.name}
                      separated={density === "full"}
                      {...repositorySectionProps(props.gitCwd!, repository)}
                    >
                      <div className="flex flex-col">
                        {/* Fork: a child repository gets the root's branch row, run in its own working tree. */}
                        {visible.branch ? (
                          <BranchToolbarBranchSelector
                            displayMode="panel"
                            className="w-full"
                            environmentId={props.environmentId}
                            threadId={props.threadId}
                            {...(props.draftId ? { draftId: props.draftId } : {})}
                            envLocked={props.envLocked}
                            startFromOrigin={false}
                            onStartFromOriginChange={ignoreStartFromOrigin}
                            onComposerFocusRequest={props.onComposerFocusRequest}
                            repositoryCwd={repositoryCwd}
                          />
                        ) : null}
                        <RepositoryGitActionsControl
                          compact={density !== "full"}
                          showActions={visible.gitActions}
                          showChanges={showChanges}
                          gitCwd={repositoryCwd}
                          name={repository.name}
                          activeThreadRef={activeThreadRef}
                          syncThreadBranch={false}
                          {...(props.draftId ? { draftId: props.draftId } : {})}
                          repositoryPath={repository.relativePath}
                          onOpenRepositoryChanges={props.onOpenChanges}
                        />
                      </div>
                    </ThreadDetailsSection>
                  );
                })}
              </>
            ) : null,
          servers:
            density === "full" && !props.draftId && visible.servers ? (
              <ThreadServersPanel environmentId={props.environmentId} threadId={props.threadId} />
            ) : null,
          automations:
            density === "full" && !props.draftId && visible.automations ? (
              <ThreadAutomationsPanel
                environmentId={props.environmentId}
                threadId={props.threadId}
              />
            ) : null,
          relationships:
            density === "full" && !props.draftId && (visible.lineage || visible.sideChats) ? (
              <ThreadRelationshipsPanel
                environmentId={props.environmentId}
                threadId={props.threadId}
                showLineage={visible.lineage}
                showSideChats={visible.sideChats}
              />
            ) : null,
          tasks:
            visible.tasks && props.taskList ? (
              <ThreadDetailsTasks plan={props.taskList} compact={density !== "full"} />
            ) : null,
          usage: visible.usage ? (
            <ThreadDetailsUsage
              {...props.usage}
              environmentId={props.environmentId}
              cwd={props.gitCwd}
            />
          ) : null,
          context:
            visible.context && props.usage.contextWindow ? (
              <ThreadDetailsContext
                usage={props.usage.contextWindow}
                onCompact={props.onCompactContext}
                compactUnavailableReason={props.compactDisabledReason}
              />
            ) : null,
          machineLoad: visible.machineLoad ? (
            <ThreadDetailsMachineLoad environmentId={props.environmentId} />
          ) : null,
        };
        return (
          <>
            <div className="group/details-items">
              <ThreadDetailsBlocks
                order={order}
                blocks={blocks}
                {...(rootRepository && props.gitCwd
                  ? {
                      versionControlHeading: {
                        title: rootRepository.name,
                        ...repositorySectionProps(props.gitCwd, rootRepository),
                      },
                    }
                  : {})}
              />

              {/* Shown only when no section above has content, so an emptied card can be refilled.
                  `:not(:empty)` instead of `>*` makes WebKit restyle the page for each added icon. */}
              <div className="p-2 group-has-[[data-thread-details-block]>*]/details-items:hidden">
                <ThreadDetailsControl
                  size="xs"
                  variant="ghost"
                  part="row"
                  panel
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setMenuPosition({ x: rect.left, y: rect.bottom });
                  }}
                >
                  <SlidersHorizontalIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
                  <span className={cn("ml-0.5", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
                    <T>Choose what to show</T>
                  </span>
                </ThreadDetailsControl>
              </div>
            </div>

            <Menu
              open={menuPosition !== null}
              onOpenChange={(open) => !open && setMenuPosition(null)}
            >
              <MenuPopup
                anchor={
                  menuPosition
                    ? {
                        getBoundingClientRect: () =>
                          new DOMRect(menuPosition.x, menuPosition.y, 0, 0),
                      }
                    : undefined
                }
                align="start"
                side="bottom"
              >
                <ThreadDetailsItemsMenuItems />
              </MenuPopup>
            </Menu>
          </>
        );
      }}
    </ThreadDetailsCard>
  );
}
