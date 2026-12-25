// Fork: atoms for T3 Connect on a saved remote environment (see remoteCloudLink.ts).
import {
  linkEnvironmentToCloud,
  readCloudLinkState,
  unlinkEnvironmentFromCloud,
} from "@t3tools/client-runtime/cloud-link";
import {
  createEnvironmentCommand,
  createEnvironmentQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";

import { connectionAtomRuntime } from "../connection/runtime";
import { webCloudLinkHost } from "./linkEnvironmentAtoms";
import { withPreparedBearerSession } from "./remoteCloudLink";

export const remoteCloudLinkState = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "web:cloud:remote-link-state",
  staleTimeMs: 30_000,
  execute: (_input: null) => withPreparedBearerSession((target) => readCloudLinkState({ target })),
});

export const linkRemoteEnvironment = createEnvironmentCommand(connectionAtomRuntime, {
  label: "web:cloud:link-remote-environment",
  execute: (input: { readonly clerkToken: string }) =>
    withPreparedBearerSession((target) =>
      Effect.flatMap(webCloudLinkHost, (host) =>
        linkEnvironmentToCloud(host, { target, clerkToken: input.clerkToken, mode: "managed" }),
      ),
    ),
});

export const unlinkRemoteEnvironment = createEnvironmentCommand(connectionAtomRuntime, {
  label: "web:cloud:unlink-remote-environment",
  execute: (input: { readonly clerkToken: string | null }) =>
    withPreparedBearerSession((target) =>
      Effect.flatMap(webCloudLinkHost, (host) =>
        unlinkEnvironmentFromCloud(host, { target, clerkToken: input.clerkToken }),
      ),
    ),
});
