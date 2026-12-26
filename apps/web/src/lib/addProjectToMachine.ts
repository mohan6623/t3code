import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import {
  type ProjectCloneSnapshot,
  projectCloneNestedProblems,
  type ProjectCloneNestedRepositoryInput,
} from "@t3tools/contracts/projectClone";
import { type M, getMessages, msg, plural, part, type Msg } from "gt-react";
import { create } from "zustand";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { suggestAppAccessForRemote } from "../components/sourceControlAppAccessToast";
import { environmentProjectClonesAtom } from "../state/projectClones";
import { projectEnvironment } from "../state/projects";
import { sourceControlEnvironment } from "../state/sourceControl";

/**
 * Fork: 100 MB, sent as the read's `maxBytes` (the server's ceiling for it). A larger file,
 * or one past an older server's ceiling (5 MB, or 1 MB without `maxBytes`), is skipped.
 */
export const COPYABLE_FILE_MAX_BYTES = 100 * 1024 * 1024;

/** The server lists at most this many ignored files, so one pick never exceeded it. */
export const COPIED_FILES_MAX_COUNT = 200;

const DEFAULT_COPIED_FILE_NAME = /^(?:\.env(?:\..+)?|\.envrc|\.dev\.vars)$/;

/** Env files are the ignored files people almost always want on a new machine. */
export function isDefaultCopiedFile(path: string): boolean {
  const name = path.split("/").at(-1) ?? path;
  return DEFAULT_COPIED_FILE_NAME.test(name);
}

/**
 * A complete read decodes a leading UTF-8 BOM away; it is the only way the text can come out
 * exactly 3 bytes shorter than the bytes read, since decoding is strict.
 */
export function withDecodedBom(read: {
  readonly contents: string;
  readonly byteLength: number;
}): string {
  const missingBytes = read.byteLength - new TextEncoder().encode(read.contents).length;
  return missingBytes === 3 ? `\uFEFF${read.contents}` : read.contents;
}

export interface AddProjectToMachineInput {
  readonly source: { readonly environmentId: EnvironmentId; readonly cwd: string };
  /** Where the source project sits below its repository root, or "". */
  readonly subdirectory: string;
  readonly target: { readonly environmentId: EnvironmentId; readonly label: string };
  readonly projectId: ProjectId;
  readonly title: string;
  readonly remoteUrl: string;
  readonly destinationPath: string;
  readonly files: ReadonlyArray<string>;
  /**
   * Fork: git repositories nested in the source project, with paths relative to it. The
   * target clones each at the same place; files below one that did not land are skipped.
   */
  readonly nestedRepositories?: ReadonlyArray<ProjectCloneNestedRepositoryInput>;
  /** Both servers carry exact bytes. Otherwise only text files copy. */
  readonly base64: boolean;
}

function failureMessage(result: Parameters<typeof squashAtomCommandFailure>[0], m: M): string {
  const error = squashAtomCommandFailure(result);
  return thrownErrorMessage(error, m) ?? m(msg("An error occurred."));
}

/**
 * Resolves when the clone finishes, or null once it is removed. A failed or
 * cancelled clone keeps waiting, since the composer offers a retry.
 */
function waitForClone(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  stopOnFailure: boolean,
  earlierStart: string | undefined,
) {
  return new Promise<ProjectCloneSnapshot | null>((resolve) => {
    const atom = environmentProjectClonesAtom(environmentId);
    let seen = false;
    let settled = false;
    let unsubscribe: (() => void) | null = null;
    const check = (clones: ReadonlyArray<ProjectCloneSnapshot>) => {
      if (settled) return;
      const clone = clones.find(
        (candidate) => candidate.projectId === projectId && candidate.startedAt !== earlierStart,
      );
      if (clone) seen = true;
      const result =
        clone?.phase === "done" || (stopOnFailure && clone && clone.phase !== "running")
          ? clone
          : !clone && seen
            ? null
            : undefined;
      if (result === undefined) return;
      settled = true;
      unsubscribe?.();
      resolve(result);
    };
    unsubscribe = appAtomRegistry.subscribe(atom, check);
    if (settled) unsubscribe();
    else check(appAtomRegistry.get(atom));
  });
}

export type ProjectFileCopy =
  | { readonly phase: "copying" }
  | {
      readonly phase: "failed";
      /** A `msg()`, resolved where it is shown so it follows the UI language. */
      readonly title: string | Msg;
      readonly failures: ReadonlyArray<string>;
      /** Fork: only nested repositories had problems; every chosen file landed. */
      readonly warning?: boolean;
    };

/** Ignored-file copies still owed to a cloned project, keyed by its scoped project key. */
const useFileCopies = create<{ copies: Readonly<Record<string, ProjectFileCopy>> }>(() => ({
  copies: {},
}));

function setFileCopy(key: string, copy: ProjectFileCopy | null) {
  useFileCopies.setState(({ copies }) => {
    const { [key]: _previous, ...rest } = copies;
    return { copies: copy === null ? rest : { ...rest, [key]: copy } };
  });
}

/** The composer holds sends until the copy lands, and shows a failed copy until dismissed. */
export function useProjectFileCopy(ref: ScopedProjectRef | null): ProjectFileCopy | null {
  return useFileCopies((state) => (ref ? (state.copies[scopedProjectKey(ref)] ?? null) : null));
}

export function dismissProjectFileCopy(ref: ScopedProjectRef) {
  setFileCopy(scopedProjectKey(ref), null);
}

/**
 * Clones onto another machine and relays ignored files through this client.
 * A handoff waits for setup to finish before it uses the project.
 */
export async function addProjectToMachine(
  input: AddProjectToMachineInput,
  options?: { readonly waitUntilReady: true },
): Promise<ProjectId> {
  const encoding = input.base64 ? ({ encoding: "base64" } as const) : {};
  // Read first, so the copy reflects the files as they were when the user asked.
  const reads = await Promise.all(
    input.files.map(async (relativePath) => {
      const result = await executeAtomQuery(
        appAtomRegistry,
        projectEnvironment.readFile({
          environmentId: input.source.environmentId,
          input: {
            cwd: input.source.cwd,
            relativePath,
            maxBytes: COPYABLE_FILE_MAX_BYTES,
            ...encoding,
          },
        }),
        { label: "Read file to copy", reportFailure: false, refresh: true },
      );
      if (result._tag === "Failure")
        return { relativePath, error: failureMessage(result, await getMessages()) };
      if (result.value.truncated)
        return { relativePath, error: (await getMessages())(msg("Too large to copy.")) };
      return {
        relativePath,
        contents: input.base64 ? result.value.contents : withDecodedBom(result.value),
      };
    }),
  );

  const targetPath = (relativePath: string) =>
    input.subdirectory ? `${input.subdirectory}/${relativePath}` : relativePath;
  // Fork: the clone lands at the repository root, so nested paths gain the subdirectory too.
  const nestedRepositories = (input.nestedRepositories ?? []).map((repository) => ({
    ...repository,
    relativePath: targetPath(repository.relativePath),
  }));
  const owesFollowUp = reads.length > 0 || nestedRepositories.length > 0;
  const requestedRef = { environmentId: input.target.environmentId, projectId: input.projectId };
  const requestedKey = scopedProjectKey(requestedRef);
  if (owesFollowUp) setFileCopy(requestedKey, { phase: "copying" });
  // A reused project's earlier clone can still be listed when the start reply arrives.
  const earlierClones = appAtomRegistry.get(
    environmentProjectClonesAtom(input.target.environmentId),
  );
  const started = await runAtomCommand(
    appAtomRegistry,
    sourceControlEnvironment.startProjectClone,
    {
      environmentId: input.target.environmentId,
      input: {
        projectId: input.projectId,
        title: input.title,
        createdAt: new Date().toISOString(),
        remoteUrl: input.remoteUrl,
        destinationPath: input.destinationPath,
        ...(nestedRepositories.length > 0 ? { nestedRepositories } : {}),
        ...(input.subdirectory ? { subdirectory: input.subdirectory } : {}),
      },
    },
    { label: "Add project to machine", reportFailure: false },
  );
  if (started._tag === "Failure") {
    setFileCopy(requestedKey, null);
    throw new Error(failureMessage(started, await getMessages()));
  }
  // The server clones for the existing project when one already owns the empty destination.
  const { projectId } = started.value;
  const earlierStart = earlierClones.find((clone) => clone.projectId === projectId)?.startedAt;
  const targetRef = { environmentId: input.target.environmentId, projectId };
  const copyKey = scopedProjectKey(targetRef);
  if (projectId !== input.projectId) {
    if (owesFollowUp) {
      setFileCopy(copyKey, { phase: "copying" });
      setFileCopy(requestedKey, null);
    }
  }
  void suggestAppAccessForRemote(input.target.environmentId, input.remoteUrl);
  if (!owesFollowUp && !options) return projectId;

  const finish = async () => {
    const clone = await waitForClone(
      input.target.environmentId,
      projectId,
      options !== undefined,
      earlierStart,
    );
    if (clone?.phase !== "done") {
      setFileCopy(copyKey, null);
      if (options)
        throw new Error(clone?.error ?? (await getMessages())(msg("Could not start the clone.")));
      return;
    }
    const failed: Array<string> = [];
    // A target too old to clone nested repositories leaves the field out; none of them landed.
    const outdatedTarget = nestedRepositories.length > 0 && clone.nestedRepositories === undefined;
    const missingRepositories = outdatedTarget
      ? nestedRepositories
      : (clone.nestedRepositories ?? []).filter((repository) => repository.status !== "cloned");
    for (const read of reads) {
      const missing = missingRepositories.find((repository) =>
        targetPath(read.relativePath).startsWith(`${repository.relativePath}/`),
      );
      if (missing) {
        failed.push(`${read.relativePath}: ${missing.relativePath} was not cloned.`);
        continue;
      }
      if (!("contents" in read)) {
        failed.push(`${read.relativePath}: ${read.error}`);
        continue;
      }
      const { contents } = read;
      const write = (cwd: string, relativePath: string) =>
        runAtomCommand(
          appAtomRegistry,
          projectEnvironment.writeFile,
          {
            environmentId: input.target.environmentId,
            input: { cwd, relativePath, contents, ...encoding },
          },
          { label: "Copy file to machine", reportFailure: false },
        );
      const { cwd } = started.value;
      let written = await write(
        input.subdirectory ? `${cwd}/${input.subdirectory}` : cwd,
        read.relativePath,
      );
      // The project stays at the repository root when the clone lacks the subdirectory.
      if (written._tag === "Failure" && input.subdirectory) {
        const atRoot = await write(cwd, targetPath(read.relativePath));
        if (atRoot._tag === "Success") written = atRoot;
      }
      if (written._tag === "Failure")
        failed.push(`${read.relativePath}: ${failureMessage(written, await getMessages())}`);
    }
    const nestedProblems = outdatedTarget
      ? nestedRepositories.map(
          (repository) =>
            `${repository.relativePath}: ${input.target.label} cannot clone nested repositories yet; update T3 Code there.`,
        )
      : projectCloneNestedProblems(clone);
    setFileCopy(
      copyKey,
      failed.length === 0 && nestedProblems.length === 0
        ? null
        : {
            phase: "failed",
            title:
              failed.length === 0
                ? msg`Some nested repositories need attention on ${{ target: input.target.label }}`
                : msg`Could not copy ${plural(
                    { count: failed.length },
                    {
                      one: part`${{ count: failed.length }} file`,
                      other: part`${{ count: failed.length }} files`,
                    },
                  )} to ${{ target: input.target.label }}`,
            failures: [...nestedProblems, ...failed],
            ...(failed.length === 0 ? { warning: true } : {}),
          },
    );
    if (options && failed.length > 0) throw new Error(failed.join("\n"));
  };
  if (options) await finish();
  else void finish();
  return projectId;
}
