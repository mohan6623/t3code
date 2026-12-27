import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as Persistence from "../platform/persistence.ts";
import * as RelayEnvironmentDiscovery from "../relay/discovery.ts";
import { request } from "../rpc/client.ts";
import {
  BearerConnectionProfile,
  BearerConnectionRegistration,
  type ConnectionCatalogEntry,
} from "../connection/catalog.ts";
import { preparePairingRegistration, reachesEnvironment } from "../connection/onboarding.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import { hasRelayRoute } from "../connection/routes.ts";
import { runEnvironmentRpcCommand } from "./runtime.ts";

// Fork: T3 Connect lists at most three machines on a free account. The rest are linked to those
// three, so a signed-in client pairs with them over the links instead of asking for codes.

/** How long to wait before trying machines that were off, or out of this device's reach, again. */
const RETRY_DELAY = "5 minutes";

/** The machines a link can add: full access, not saved, not removed here, not on the account. */
function adoptableLinks(input: {
  readonly links: ReadonlyArray<PeerLinkSummary>;
  readonly saved: ReadonlyMap<EnvironmentId, unknown>;
  readonly removed: ReadonlyArray<EnvironmentId>;
  /** T3 Connect saves these itself, with a route that also works away from the tailnet. */
  readonly account: ReadonlyMap<string, unknown>;
}): ReadonlyArray<PeerLinkSummary> {
  return input.links.filter(
    (link) =>
      link.access === "full-access" &&
      link.status !== "expired" &&
      !input.saved.has(link.environmentId) &&
      !input.removed.includes(link.environmentId) &&
      !input.account.has(link.environmentId),
  );
}

const relayEnvironmentIds = (entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>) =>
  [...entries.values()]
    .filter((entry) => entry.enabled && hasRelayRoute(entry))
    .map((entry) => entry.target.environmentId)
    .sort();

/** Pairs with one linked machine. False when it is worth trying again later. */
const adoptLink = Effect.fn("clientRuntime.state.adoptLink")(function* (
  via: EnvironmentId,
  link: PeerLinkSummary,
  generation: number,
) {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  // Asked before a code is minted, so a device off the tailnet leaves no unused codes behind.
  const reached = yield* Effect.forEach(
    link.urls,
    (host) => reachesEnvironment({ host, environmentId: link.environmentId }),
    { concurrency: "unbounded" },
  );
  const host = link.urls.find((_, index) => reached[index]);
  if (host === undefined) return false;
  const pairing = yield* runEnvironmentRpcCommand(via, WS_METHODS.peerLinksPairClient, {
    environmentId: link.environmentId,
  });
  if (pairing.type === "unsupported") return pairing.reason !== "unreachable";
  const paired = yield* preparePairingRegistration({
    host,
    pairingCode: pairing.credential,
    expectedEnvironmentId: link.environmentId,
  });
  yield* registry.register(
    new BearerConnectionRegistration({
      target: paired.target,
      credential: paired.credential,
      // Held for the signed-in account, so signing out removes it with the account's machines.
      profile: new BearerConnectionProfile({ ...paired.profile, pairedOver: "t3-connect" }),
    }),
    { adopt: generation },
  );
  return true;
});

/** Adds every machine `via` links to. True once none is left to try again. */
export const adoptLinksThrough = Effect.fn("clientRuntime.state.adoptLinksThrough")(function* (
  via: EnvironmentId,
) {
  const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
  const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
  const storage = yield* Persistence.ConnectionTargetStore;
  const generation = yield* registry.relayGeneration;
  const { links } = yield* registry.run(via, request(WS_METHODS.peerLinksList, {}));
  const account = yield* SubscriptionRef.get(discovery.state);
  if (!account.listed || account.relayGeneration !== generation) return false;
  const candidates = adoptableLinks({
    links,
    saved: yield* SubscriptionRef.get(registry.entries),
    removed: yield* storage.listRemoved,
    account: account.environments,
  });
  let settled = true;
  for (const link of candidates) {
    const done =
      link.status === "reachable" &&
      (yield* adoptLink(via, link, generation).pipe(
        Effect.catch((error) =>
          Effect.logWarning("Could not connect to a linked environment.", {
            environmentId: link.environmentId,
            error,
            // Refused rather than out of reach: another try would only mint another unused code.
          }).pipe(Effect.as(error._tag === "ConnectionBlockedError")),
        ),
      ));
    settled &&= done;
  }
  return settled;
});

/**
 * While a T3 Connect machine is connected, connects this client to every machine it links to with
 * full access. One the user removed stays removed until the next sign-in, as with account machines.
 */
const adoptLinkedEnvironments = Effect.fn("clientRuntime.state.adoptLinkedEnvironments")(
  function* () {
    const registry = yield* EnvironmentRegistry.EnvironmentRegistry;
    const discovery = yield* RelayEnvironmentDiscovery.RelayEnvironmentDiscovery;
    // The account's machines mostly link to the same ones; one at a time adds each once.
    const lock = yield* Semaphore.make(1);

    const follow = Effect.fnUntraced(function* (via: EnvironmentId) {
      yield* SubscriptionRef.changes(discovery.state).pipe(
        Stream.filter((state) => state.listed && state.relayGeneration !== undefined),
        Stream.take(1),
        Stream.runDrain,
      );
      while (
        !(yield* lock
          .withPermits(1)(adoptLinksThrough(via))
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Could not read linked environments.", { via, error }).pipe(
                Effect.as(false),
              ),
            ),
          ))
      ) {
        yield* Effect.sleep(RETRY_DELAY);
      }
    });

    yield* SubscriptionRef.changes(registry.entries).pipe(
      Stream.map(relayEnvironmentIds),
      Stream.changesWith((left, right) => left.join() === right.join()),
      Stream.switchMap((ids) =>
        Stream.mergeAll(
          ids.map((id) =>
            registry.stateChanges(id).pipe(
              Stream.map((state) => state.phase === "connected"),
              Stream.changes,
              Stream.switchMap((connected) =>
                connected ? Stream.fromEffect(follow(id)) : Stream.empty,
              ),
              Stream.catch(() => Stream.empty),
            ),
          ),
          { concurrency: "unbounded" },
        ),
      ),
      Stream.runDrain,
    );
  },
);

export const layer = Layer.effectDiscard(adoptLinkedEnvironments().pipe(Effect.forkScoped));
