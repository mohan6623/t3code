import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { MACHINE_SYMBOLS } from "@t3tools/client-runtime/machine-symbols";
import {
  buildHomeProjectScopes,
  resolveHomeProjectFilterScope,
  sortHomeProjectScopes,
} from "@t3tools/client-runtime/state/home-project-scopes";
import {
  groupIconFallbacks,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { T3UIKit } from "app-t3uikit";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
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

const labelCollator = new Intl.Collator();

// The threads when the sheet opened: working ones must not reorder the projects under a finger.
const openedThreadsAtom = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([]).pipe(Atom.keepAlive);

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
  return {
    environments,
    environmentId,
    projects: pickableProjectGroups(
      sortHomeProjectScopes({
        scopes,
        threads: get(openedThreadsAtom),
        pendingTasks: [],
        projectSortOrder: "updated_at",
      }),
    ),
    projectKey:
      resolveHomeProjectFilterScope(scopes, allProjects, {
        selectedProjectKey: saved.projectKey,
        projectGroupingMode,
      })?.key ?? null,
  };
});

const saveFilters = (patch: Partial<Preferences["threadListFilters"]>) =>
  void savePreferences({
    threadListFilters: { ...readPreferences().threadListFilters, ...patch },
  });

/** Fork: Chats' filter as a sheet: one tap switches the project, and the machines sit below. */
export function openProjectFilterSheet(): void {
  appAtomRegistry.set(
    openedThreadsAtom,
    appAtomRegistry.get(environmentThreadShells.navigationThreadShellsAtom),
  );
  const { environments, projects } = appAtomRegistry.get(choicesAtom);
  if (sheet === undefined) {
    sheet = new ViewController();
    renderRoot(
      <RegistryContext.Provider value={appAtomRegistry}>
        <SheetContent />
      </RegistryContext.Provider>,
      sheet,
    );
  }
  // The native sheet is sized before the content lays out, so every part has a set height.
  const rows = Math.ceil((projects.length + 1) / 2);
  uikit().presentSheet(
    sheet,
    mNow(msg("Projects")),
    "",
    false,
    () => {},
    () => {},
    undefined,
    rows * (TILE + GAP) + (environments.length > 1 ? GAP + HEADING + CHIPS : GAP),
  );
}

function SheetContent() {
  const theme = useTheme();
  const m = useMessages();
  const { environments, environmentId, projects, projectKey } = useAtomValue(choicesAtom);
  const { machineByEnvironmentId } = useAtomValue(threadListEnvironmentsAtom);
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
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent>
        <View layout={{ paddingLeft: EDGE, paddingRight: EDGE }}>
          {rows.map((row) => (
            <View key={row[0]!.key} layout={{ flexDirection: "row", gap: GAP, marginBottom: GAP }}>
              {row}
              {row.length === 1 ? <View layout={{ flex: 1 }} /> : null}
            </View>
          ))}
        </View>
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
                  onPress: () => saveFilters({ environmentId: null }),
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
                    onPress: () => saveFilters({ environmentId: environment.environmentId }),
                  }}
                />
              ))}
            </ChipRow>
          </View>
        ) : null}
      </ScrollViewContent>
    </ScrollView>
  );
}

function ProjectTile(props: {
  readonly label: string;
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
      <Text
        fontSize={14}
        fontWeight="medium"
        color={props.selected ? theme.primaryText : theme.foreground}
        numberOfLines={2}
        layout={{ flex: 1 }}
      >
        {props.label}
      </Text>
      {props.selected ? <Icon name="checkmark" size={14} color={theme.primaryText} /> : null}
    </Pressable>
  );
}
