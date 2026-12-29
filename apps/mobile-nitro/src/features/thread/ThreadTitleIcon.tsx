import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  buildHomeProjectScopes,
  homeProjectIconFallbacksByKey,
} from "@t3tools/client-runtime/state/home-project-scopes";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { useId, useLayoutEffect } from "react";
import { Platform } from "nitro-ui-core";
import { renderRoot, ViewController } from "nitro-ui-renderer";

import { m as mNow } from "../../i18n/messages.ts";
import { useIsFocused } from "../../lib/screenState.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentProjects } from "../../state/threads.ts";
import { ProjectFavicon } from "../../ui/ProjectFavicon.tsx";

const SIZE = 28;

/** The screen whose header holds the one icon root, and the project it shows. */
interface Shown {
  readonly owner: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}

const shownAtom = Atom.make<Shown | null>(null).pipe(Atom.keepAlive);

const iconAtom = Atom.make((get) => {
  const shown = get(shownAtom);
  if (shown === null) return null;
  const projects = get(environmentProjects.projectsAtom);
  const project = projects.find(
    (entry) => entry.environmentId === shown.environmentId && entry.id === shown.projectId,
  );
  if (project === undefined) return null;
  const { projectGroupingMode } = get(preferencesAtom);
  const scopes = buildHomeProjectScopes(
    { projects, environmentId: null, projectGroupingMode },
    mNow,
  );
  return {
    project,
    fallbacks: homeProjectIconFallbacksByKey(scopes).get(`${project.environmentId}:${project.id}`),
  };
});

let root: ViewController | undefined;

function iconRoot(): ViewController {
  if (root === undefined) {
    root = new ViewController();
    renderRoot(
      <RegistryContext.Provider value={appAtomRegistry}>
        <TitleIcon />
      </RegistryContext.Provider>,
      root,
    );
  }
  return root;
}

function TitleIcon() {
  const icon = useAtomValue(iconAtom);
  if (icon === null) return null;
  const { project, fallbacks } = icon;
  return (
    <ProjectFavicon
      environmentId={project.environmentId}
      projectTitle={project.title}
      workspaceRoot={project.workspaceRoot}
      faviconPath={project.faviconPath}
      projectIcon={project.projectIcon}
      size={SIZE}
      {...(fallbacks === undefined ? {} : { fallbackProjects: fallbacks })}
    />
  );
}

/**
 * Fork: the project's icon for a thread's Android header. The native toolbar takes a rendered
 * root, and a root is never freed, so every thread shares one and the focused screen holds it.
 */
export function useThreadTitleIcon(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
): ViewController | undefined {
  const owner = useId();
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (Platform.OS !== "android" || !focused || projectId === null) return;
    appAtomRegistry.set(shownAtom, { owner, environmentId, projectId });
  }, [environmentId, focused, owner, projectId]);
  const held = useAtomValue(shownAtom, (shown) => shown?.owner === owner);
  return held && projectId !== null ? iconRoot() : undefined;
}
