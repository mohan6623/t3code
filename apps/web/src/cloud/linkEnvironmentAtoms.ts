import { createCloudLinkCommands } from "@t3tools/client-runtime/cloud-link";
import * as Effect from "effect/Effect";
import { getMessages } from "gt-react";

import { connectionAtomRuntime } from "../connection/runtime";
import { resolveCloudPublicConfig } from "./publicConfig";
import { ensureRelayClientAvailable } from "./relayClientInstall";

export const webCloudLinkHost = Effect.map(
  Effect.promise(() => getMessages()),
  (m) => ({
    relayUrl: resolveCloudPublicConfig().relayUrl,
    m,
    prepareTunnel: ensureRelayClientAvailable,
  }),
);

export const cloudLinkCommands = createCloudLinkCommands(
  connectionAtomRuntime,
  "web",
  webCloudLinkHost,
);

export const {
  link: linkEnvironment,
  unlink: unlinkEnvironment,
  updatePreferences: updateEnvironmentPreferences,
  checkReachability,
  readLinkState,
} = cloudLinkCommands;
