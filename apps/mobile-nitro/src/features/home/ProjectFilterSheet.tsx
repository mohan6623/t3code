import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { MACHINE_SYMBOLS } from "@t3tools/client-runtime/machine-symbols";
import {
  buildHomeProjectScopes,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
} from "@t3tools/client-runtime/state/home-project-scopes";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { T3UIKit } from "app-t3uikit";
import * as Atom from "effect/reactivity/Atom";
import { msg, part, plural } from "gt-i18n";
import type { ReactNode } from "react";
import {
  renderRoot,
  ScrollView,
  ScrollViewContent,
  Text,
  View,
  ViewController,
} from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import type { Preferences } from "../../state/preferences.logic.ts";
import { preferencesAtom, readPreferences, savePreferences } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { threadListEnvironmentsAtom, workspaceConnections } from "../../state/threadList.ts";
import { environmentProjects, environmentThreadShells } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ButtonChip, ChipRow } from "../../ui/MenuChips.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { ProjectFavicon } from "../../ui/ProjectFavicon.tsx";
import { colorWithAlpha, useTheme } from "../../ui/theme.ts";

let sheet: ViewController | undefined;
let native: T3UIKit | undefined;
const uikit = () => (native ??= new T3UIKit());

const EDGE = 16;
const GAP = 8;
const TILE = 56;
const ICON = 28;
const HEADING = 20;
// ChipRow's own height with the margins it brings.
const CHIPS = 54;
const TOGGLE = 40;
// Beside "All projects", these fill three rows.
const RECENT_COUNT = 5;

const labelCollator = new Intl.Collator();

// The threads when the sheet opened: working ones must not reorder the projects under a finger.
const openedThreadsAtom = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]).pipe(Atom.keepAlive);

/** Whether every project is listed, not just the ones used last. */
const expandedAtom = Atom.make(false).pipe(Atom.keepAlive);

/** What the sheet offers and which of it is on, resolved the way Chats resolves its filter. */
const choicesAtom = Atom.make((get) => {
  const { threadListFilters: saved, projectGroupingMode } = get(preferencesAtom);
  const environments = get(workspaceConnections.environmentsAtom)
    .filter((environment) => environment.isEnabled)
    .toSorted((left, right) =>
      labelCollator.compare(left.environmentLabel, right.environmentLabel),
    );
  const environmentId =
    environments.find((environment) => environment.environmentId === saved.environmentId)
      ?.environmentId ?? null;
  const allProjects = get(environmentProjects.projectsAtom);
  const scopes = buildHomeProjectScopes(
    { projects: allProjects, environmentId, projectGroupingMode },
    mNow,
  );
  const projectKey =
    resolveHomeProjectFilterScope(scopes, allProjects, {
      selectedProjectKey: saved.projectKey,
      projectGroupingMode,
    })?.key ?? null;
  // By last use alone: pinned projects first would leave the short list little room for the rest.
  const projects = sortHomeProjectScopes({
    scopes: scopes.filter((scope) => !scope.archived),
    threads: get(openedThreadsAtom),
    pendingTasks: [],
    projectSortOrder: "updated_at",
  });
  const recent = projects.slice(0, RECENT_COUNT);
  const selected = projects.find((scope) => scope.key === projectKey);
  // Two leftovers would cost a tap to save one row.
  const short =
    projects.length <= RECENT_COUNT + 2
      ? projects
      : selected === undefined || recent.includes(selected)
        ? recent
        : [...recent.slice(0, -1), selected];
  const titles = new Map<string, number>();
  for (const { title } of projects) titles.set(title, (titles.get(title) ?? 0) + 1);
  return {
    environments,
    environmentId,
    projects: get(expandedAtom) ? projects : short,
    hiddenCount: projects.length - short.length,
    sharedTitles: new Set([...titles].flatMap(([title, count]) => (count > 1 ? [title] : []))),
    projectKey,
  };
});

/** The native sheet is sized before its content lays out, so every part has a set height. */
function sheetHeight({
  projects,
  hiddenCount,
  environments,
}: Atom.Type<typeof choicesAtom>): number {
  return (
    Math.ceil((projects.length + 1) / 2) * (TILE + GAP) +
    (hiddenCount > 0 ? TOGGLE : 0) +
    (environments.length > 1 ? GAP + HEADING + CHIPS : 0) +
    GAP
  );
}

/** Follows a change of what is listed with the open sheet's height. */
const fitSheet = () => uikit().resizeSheet(sheetHeight(appAtomRegistry.get(choicesAtom)));

const saveFilters = (patch: Partial<Preferences["threadListFilters"]>) =>
  void savePreferences({
    threadListFilters: { ...readPreferences().threadListFilters, ...patch },
  });

/** Fork: Chats' filter as a sheet of the projects used last, with the machines below. */
export function openProjectFilterSheet(): void {
  appAtomRegistry.set(
    openedThreadsAtom,
    appAtomRegistry.get(environmentThreadShells.navigationThreadShellsAtom),
  );
  appAtomRegistry.set(expandedAtom, false);
  if (sheet === undefined) {
    sheet = new ViewController();
    renderRoot(
      <RegistryContext.Provider value={appAtomRegistry}>
        <SheetContent />
      </RegistryContext.Provider>,
      sheet,
    );
  }
  uikit().presentSheet(
    sheet,
    mNow(msg("Projects")),
    "",
    false,
    () => {},
    () => {},
    undefined,
    sheetHeight(appAtomRegistry.get(choicesAtom)),
  );
}

function SheetContent() {
  const theme = useTheme();
  const m = useMessages();
  const { environments, environmentId, projects, hiddenCount, sharedTitles, projectKey } =
    useAtomValue(choicesAtom);
  const expanded = useAtomValue(expandedAtom);
  const { machineByEnvironmentId } = useAtomValue(threadListEnvironmentsAtom);
  const machineName = (id: string) =>
    environments.find((environment) => environment.environmentId === id)?.environmentLabel;
  const chooseEnvironment = (id: Preferences["threadListFilters"]["environmentId"]) => {
    saveFilters({ environmentId: id });
    fitSheet();
  };
  const choose = (key: string | null) => {
    saveFilters({ projectKey: key });
    uikit().dismissSheet();
  };
  const tiles = [
    <ProjectTile
      key="all"
      label={m(msg("All projects"))}
      icon={<Icon name="square.grid.2x2" size={20} color={theme.iconMuted} />}
      selected={projectKey === null}
      onPress={() => choose(null)}
    />,
    ...projects.map((scope) => {
      const project = scope.representative;
      return (
        <ProjectTile
          key={scope.key}
          label={scope.title}
          detail={sharedTitles.has(scope.title) ? machineName(project.environmentId) : undefined}
          icon={
            <ProjectFavicon
              environmentId={project.environmentId}
              projectTitle={scope.title}
              workspaceRoot={project.workspaceRoot}
              faviconPath={project.faviconPath}
              projectIcon={project.projectIcon}
              size={ICON}
              fallbackProjects={groupIconFallbacks(scope.projects, project)}
            />
          }
          selected={projectKey === scope.key}
          onPress={() => choose(scope.key)}
        />
      );
    }),
  ];
  const rows = Array.from({ length: Math.ceil(tiles.length / 2) }, (_, row) =>
    tiles.slice(row * 2, row * 2 + 2),
  );
  return (
    <View layout={{ flex: 1 }}>
      <ScrollView layout={{ flex: 1 }} isNestedScrollingEnabled>
        <ScrollViewContent>
          <View layout={{ paddingLeft: EDGE, paddingRight: EDGE }}>
            {rows.map((row) => (
              <View
                key={row[0]!.key}
                layout={{ flexDirection: "row", gap: GAP, marginBottom: GAP }}
              >
                {row}
                {row.length === 1 ? <View layout={{ flex: 1 }} /> : null}
              </View>
            ))}
          </View>
        </ScrollViewContent>
      </ScrollView>
      {hiddenCount > 0 ? (
        <Pressable
          onPress={() => {
            appAtomRegistry.set(expandedAtom, !expanded);
            fitSheet();
          }}
          layout={{
            height: TOGGLE,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
          }}
        >
          <Text fontSize={14} fontWeight="medium" color={theme.primaryText} numberOfLines={1}>
            {expanded
              ? m(msg("Show less"))
              : m(
                  msg`${plural({ count: hiddenCount }, { one: part`Show ${{ count: hiddenCount }} more`, other: part`Show ${{ count: hiddenCount }} more` })}`,
                )}
          </Text>
          <Icon
            name={expanded ? "chevron.up" : "chevron.down"}
            size={12}
            color={theme.primaryText}
          />
        </Pressable>
      ) : null}
      {environments.length > 1 ? (
        <View layout={{ paddingTop: GAP }}>
          <View layout={{ height: HEADING, paddingLeft: EDGE, paddingRight: EDGE }}>
            <Text fontSize={13} fontWeight="medium" color={theme.muted} numberOfLines={1}>
              {m(msg({ context: "filter menu heading" })`Environment`)}
            </Text>
          </View>
          <ChipRow inset={EDGE}>
            <ButtonChip
              key="all"
              chip={{
                id: "all",
                label: m(msg("All environments")),
                icon: "square.stack.3d.up",
                active: environmentId === null,
                onPress: () => chooseEnvironment(null),
              }}
            />
            {environments.map((environment) => (
              <ButtonChip
                key={environment.environmentId}
                chip={{
                  id: environment.environmentId,
                  label: environment.environmentLabel,
                  icon: MACHINE_SYMBOLS[
                    machineByEnvironmentId.get(environment.environmentId) ?? "server"
                  ],
                  active: environment.environmentId === environmentId,
                  onPress: () => chooseEnvironment(environment.environmentId),
                }}
              />
            ))}
          </ChipRow>
        </View>
      ) : null}
      <View layout={{ height: GAP }} />
    </View>
  );
}

function ProjectTile(props: {
  readonly label: string;
  /** A second line, for projects that share a name. */
  readonly detail?: string | undefined;
  readonly icon: ReactNode;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      layout={{
        flex: 1,
        height: TILE,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingLeft: 12,
        paddingRight: 10,
        borderWidth: 1,
      }}
      style={{
        background: props.selected ? colorWithAlpha(theme.primary, 0.16) : theme.groupedCard,
        borderColor: props.selected ? theme.primary : theme.borderSubtle,
        cornerRadius: 16,
      }}
    >
      <View layout={{ width: ICON, height: ICON, alignItems: "center", justifyContent: "center" }}>
        {props.icon}
      </View>
      <View layout={{ flex: 1 }}>
        <Text
          fontSize={14}
          fontWeight="medium"
          color={props.selected ? theme.primaryText : theme.foreground}
          numberOfLines={props.detail === undefined ? 2 : 1}
        >
          {props.label}
        </Text>
        {props.detail === undefined ? null : (
          <Text fontSize={12} color={theme.muted} numberOfLines={1}>
            {props.detail}
          </Text>
        )}
      </View>
      {props.selected ? <Icon name="checkmark" size={14} color={theme.primaryText} /> : null}
    </Pressable>
  );
}
