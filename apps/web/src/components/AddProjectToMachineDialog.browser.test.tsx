import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectCloneSnapshot } from "@t3tools/contracts/projectClone";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act, render } from "../../test/render";

const clone = vi.hoisted(() => vi.fn());
const snapshots = vi.hoisted(() => vi.fn<() => ReadonlyArray<ProjectCloneSnapshot>>());

vi.mock(import("../lib/addProjectToMachine"), async (original) => ({
  ...(await original()),
  addProjectToMachine: clone,
}));
vi.mock(import("../state/projectClones"), async (original) => ({
  ...(await original()),
  // Clones land on the target machine only.
  useEnvironmentProjectClones: (environmentId) =>
    environmentId === "environment-2" ? snapshots() : [],
}));

const project = vi.hoisted(() => {
  let value: unknown = null;
  const listeners = new Set<() => void>();
  return {
    // Each test starts from no project and no listeners left by an earlier test.
    setup: (initial: unknown) => {
      value = initial;
      listeners.clear();
    },
    get: () => value,
    set: (next: unknown) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock(import("../state/entities"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await original()),
    readProject: (() => project.get()) as never,
    subscribeProject: ((_ref: unknown, listener: (value: unknown) => void) =>
      project.subscribe(() => listener(project.get()))) as never,
    useProject: (() => useSyncExternalStore(project.subscribe, project.get)) as never,
  };
});
// Fork: a test can give the source machine an ignored-file listing to show.
const sourceListing = vi.hoisted(() => ({
  environments: [] as unknown[],
  data: null as unknown,
}));
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      ...sourceListing.environments,
      { environmentId: EnvironmentId.make("environment-2") },
      {
        environmentId: EnvironmentId.make("environment-3"),
        serverConfig: {
          environment: {
            platform: { machine: "linux" },
            capabilities: { ignoredFileListing: true, ignoredFileSearch: true },
          },
        },
      },
    ],
  })) as never,
}));
vi.mock(import("../state/query"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentQuery: ((atom: never) =>
      sourceListing.data === null
        ? actual.useEnvironmentQuery(atom)
        : {
            data: atom === null ? null : sourceListing.data,
            dataUpdatedAt: 0,
            error: null,
            failure: null,
            isPending: false,
            isSuccess: atom !== null,
            refresh: () => undefined,
          }) as never,
  };
});
vi.mock(import("../state/projects"), async (original) => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const actual = await original();
  const listing = Atom.make(
    AsyncResult.success({ files: [{ path: ".env", byteLength: 12 }], truncated: true }),
  );
  return {
    ...actual,
    projectEnvironment: { ...actual.projectEnvironment, listIgnoredFiles: () => listing },
  };
});
vi.mock(import("../hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useNewThreadHandler: (() => () => undefined) as never,
}));
vi.mock(import("../hooks/useAddProjectTargets"), async (original) => ({
  ...(await original()),
  useAddProjectTargets: () => [
    {
      environmentId: EnvironmentId.make("environment-2"),
      label: "Remote machine",
      machine: "linux",
    },
  ],
}));
vi.mock(import("../hooks/useLogicalProjectEnvironments"), async (original) => ({
  ...(await original()),
  useLogicalProjectEnvironments: (() => []) as never,
}));
vi.mock(import("../state/use-atom-command"), () => ({
  useAtomCommand: (() => async () => ({ _tag: "Success" })) as never,
}));
import {
  AddProjectToMachineDialogHost,
  openAddProjectToMachine,
} from "./AddProjectToMachineDialog";

const environmentId = EnvironmentId.make("environment-1");
const projectRef = scopeProjectRef(environmentId, ProjectId.make("project-1"));
const PROJECT = {
  environmentId,
  id: projectRef.projectId,
  title: "Repo",
  workspaceRoot: "/repo",
  repositoryIdentity: null,
};

describe("AddProjectToMachineDialog", () => {
  it("lists nested repositories and their ignored files", async () => {
    project.setup(PROJECT);
    sourceListing.environments = [
      {
        environmentId,
        label: "Laptop",
        serverConfig: {
          environment: {
            platform: { machine: "laptop" },
            capabilities: { ignoredFileListing: true },
          },
        },
      },
    ];
    sourceListing.data = {
      files: [{ path: ".env", byteLength: 6 }],
      truncated: false,
      nestedRepositories: [
        {
          relativePath: "backend",
          name: "backend",
          remoteUrl: null,
          branch: "main",
          branchPushed: false,
          unpushedCommits: 0,
          files: [],
          truncated: false,
        },
        {
          relativePath: "frontend",
          name: "frontend",
          remoteUrl: "https://example.com/frontend.git",
          branch: "feature",
          branchPushed: true,
          unpushedCommits: 0,
          files: [{ path: ".env", byteLength: 8 }],
          truncated: false,
        },
      ],
    };
    try {
      await using screen = await render(<AddProjectToMachineDialogHost />);
      await act(() => openAddProjectToMachine({ projectRef, targetEnvironmentId: null }));

      await expect.element(screen.getByText("Nested repositories")).toBeInTheDocument();
      await expect.element(screen.getByText("3 git clones")).toBeInTheDocument();
      await expect.element(screen.getByText("No remote, skipped")).toBeInTheDocument();
      await expect.element(screen.getByText("feature", { exact: true })).toBeInTheDocument();
      await expect.element(screen.getByText("frontend/.env")).toBeInTheDocument();
      // Env files are picked by default, the nested repository's included.
      await expect.element(screen.getByText("+ 2 files")).toBeInTheDocument();
    } finally {
      sourceListing.environments = [];
      sourceListing.data = null;
    }
  });

  it("keeps the move waiting in the clone dialog until project setup finishes", async () => {
    project.setup(PROJECT);
    const ready = Promise.withResolvers<ProjectId>();
    clone.mockImplementationOnce(() => ready.promise);
    const onReady = vi.fn();
    const targetEnvironmentId = EnvironmentId.make("environment-2");
    await using screen = await render(<AddProjectToMachineDialogHost />);

    await act(() => openAddProjectToMachine({ projectRef, targetEnvironmentId, onReady }));
    await screen.getByRole("textbox", { name: /^Folder on/ }).fill("/checkout");
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
    expect(onReady).not.toHaveBeenCalled();
    const projectId = ProjectId.make("cloned-project");
    await act(() => ready.resolve(projectId));
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    expect(onReady).toHaveBeenCalledWith(scopeProjectRef(targetEnvironmentId, projectId));
  });
});
