import { AuthAccessTokenType } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { ClientPresentation } from "../platform/capabilities.ts";
import { ConnectionTargetStore } from "../platform/persistence.ts";
import {
  EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
  RelayEnvironmentDiscovery,
  type RelayEnvironmentDiscoveryState,
} from "../relay/discovery.ts";
import { layerRemoteHttpClient } from "../rpc/http.ts";
import type { ConnectionRegistration } from "../connection/catalog.ts";
import { EnvironmentSessions } from "./environmentSessions.ts";
import { adoptLinksThrough } from "./linkedAdoption.ts";
import { EnvironmentRegistry } from "../connection/registry.ts";
import { EnvironmentSupervisor } from "../connection/supervisor.ts";

const VIA = EnvironmentId.make("via");
const GENERATION = 3;
const at = DateTime.makeUnsafe("2026-12-27T00:00:00Z");

const link = (id: string, over: Partial<PeerLinkSummary> = {}): PeerLinkSummary => ({
  environmentId: EnvironmentId.make(id),
  label: id,
  urls: [`https://${id}.test`],
  access: "full-access",
  linkedAt: at,
  expiresAt: at,
  lastReachedAt: null,
  lastError: null,
  status: "reachable",
  ...over,
});

/** A device whose network reaches `hosts`, signed in and connected to `via`. */
const sweep = Effect.fnUntraced(function* (input: {
  readonly links: ReadonlyArray<PeerLinkSummary>;
  readonly hosts: ReadonlyArray<string>;
  readonly saved?: string;
  readonly removed?: string;
  readonly account?: string;
  readonly listedGeneration?: number;
}) {
  const codesFor: Array<string> = [];
  const added: Array<{ registration: ConnectionRegistration; options: unknown }> = [];
  const fetch = async (request: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(new Request(request, init).url);
    const id = url.hostname.replace(".test", "");
    if (!input.hosts.includes(id)) throw new TypeError("unreachable");
    return url.pathname === "/oauth/token"
      ? Response.json({
          access_token: `token-${id}`,
          issued_token_type: AuthAccessTokenType,
          token_type: "Bearer",
          expires_in: 3600,
          scope: "access:read",
        })
      : Response.json({
          environmentId: id,
          label: id,
          platform: { os: "linux", arch: "x64" },
          serverVersion: "0.0.0-test",
          orchestrationProtocolVersion: id === "old" ? 0 : ORCHESTRATION_PROTOCOL_VERSION,
          capabilities: { repositoryIdentity: true },
        });
  };
  const supervisor = {
    target: { environmentId: VIA },
    session: yield* SubscriptionRef.make(
      Option.some({
        client: {
          [WS_METHODS.peerLinksList]: () => Effect.succeed({ links: input.links }),
          [WS_METHODS.peerLinksPairClient]: (request: { environmentId: string }) => {
            codesFor.push(request.environmentId);
            return Effect.succeed({ type: "credential", credential: "PAIRCODE1234" });
          },
        },
      }),
    ),
  } as unknown as EnvironmentSupervisor["Service"];
  const registry = {
    relayGeneration: Effect.succeed(GENERATION),
    entries: yield* SubscriptionRef.make(new Map(input.saved ? [[input.saved, {}]] : [])),
    run: <A, E, R>(_id: EnvironmentId, effect: Effect.Effect<A, E, R>) =>
      Effect.provideService(effect, EnvironmentSupervisor, supervisor),
    register: (registration: ConnectionRegistration, options: unknown) =>
      Effect.sync(() => void added.push({ registration, options })),
  } as unknown as EnvironmentRegistry["Service"];
  const settled = yield* adoptLinksThrough(VIA).pipe(
    Effect.provide(
      Layer.mergeAll(
        layerRemoteHttpClient(fetch as typeof globalThis.fetch),
        Layer.succeed(EnvironmentRegistry, registry),
        Layer.succeed(EnvironmentSessions, {
          authorize: () => Effect.void,
        } as unknown as EnvironmentSessions["Service"]),
        Layer.succeed(ClientPresentation, { metadata: { label: "Phone", deviceType: "mobile" } }),
        Layer.succeed(ConnectionTargetStore, {
          listRemoved: Effect.succeed(input.removed ? [EnvironmentId.make(input.removed)] : []),
        } as unknown as ConnectionTargetStore["Service"]),
        Layer.succeed(RelayEnvironmentDiscovery, {
          state: yield* SubscriptionRef.make<RelayEnvironmentDiscoveryState>({
            ...EMPTY_RELAY_ENVIRONMENT_DISCOVERY_STATE,
            listed: true,
            relayGeneration: input.listedGeneration ?? GENERATION,
            environments: new Map(input.account ? [[input.account, {} as never]] : []),
          }),
          refresh: Effect.void,
          relist: Effect.void,
          check: () => Effect.void,
        }),
      ),
    ),
  );
  return { settled, codesFor, added };
});

it.effect("pairs with a linked machine and ties it to the signed-in account", () =>
  Effect.gen(function* () {
    const { settled, codesFor, added } = yield* sweep({
      links: [link("oracle")],
      hosts: ["oracle"],
    });
    expect(settled).toBe(true);
    expect(codesFor).toEqual(["oracle"]);
    expect(added).toMatchObject([
      {
        registration: {
          target: { environmentId: "oracle" },
          profile: { httpBaseUrl: "https://oracle.test/", pairedOver: "t3-connect" },
          credential: { token: "token-oracle" },
        },
        options: { adopt: GENERATION },
      },
    ]);
  }),
);

it.effect("leaves saved, removed, account, read-only and expired machines alone", () =>
  Effect.gen(function* () {
    const ids = ["saved", "removed", "account", "limited", "expired"];
    const { settled, codesFor, added } = yield* sweep({
      links: [
        link("saved"),
        link("removed"),
        link("account"),
        link("limited", { access: "read-only" }),
        link("expired", { status: "expired" }),
      ],
      hosts: ids,
      saved: "saved",
      removed: "removed",
      account: "account",
    });
    expect({ settled, codesFor, added }).toEqual({ settled: true, codesFor: [], added: [] });
  }),
);

it.effect("asks for no code and tries again later when this device cannot reach a machine", () =>
  Effect.gen(function* () {
    const { settled, codesFor, added } = yield* sweep({
      links: [link("away"), link("off", { status: "unreachable" }), link("oracle")],
      hosts: ["oracle"],
    });
    expect(settled).toBe(false);
    expect(codesFor).toEqual(["oracle"]);
    expect(added).toHaveLength(1);
  }),
);

it.effect("does not keep asking for codes when a machine cannot be added", () =>
  Effect.gen(function* () {
    // Its server is too old for this client.
    const { settled, codesFor } = yield* sweep({ links: [link("old")], hosts: ["old"] });
    expect({ settled, codesFor }).toEqual({ settled: true, codesFor: ["old"] });
  }),
);

it.effect("adds nothing from an account listing made before the current sign-in", () =>
  Effect.gen(function* () {
    const { settled, codesFor } = yield* sweep({
      links: [link("oracle")],
      hosts: ["oracle"],
      listedGeneration: GENERATION - 1,
    });
    expect({ settled, codesFor }).toEqual({ settled: false, codesFor: [] });
  }),
);
