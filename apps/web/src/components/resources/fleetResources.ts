// Fork: one reading per connected machine, for the Resources button and popover.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import * as Atom from "effect/reactivity/Atom";

import type { EnvironmentPresentation } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { hostUsage, type HostUsage, type MachineEntry } from "./ResourcesPopover.logic";

export interface FleetReading {
  readonly environmentId: EnvironmentId;
  readonly snapshot: HostResourcesSnapshot | null;
  readonly usage: HostUsage | null;
}

/** Live snapshots of every connected machine; mount only while the popover is open. */
// Keyed by content: callers derive the id list every render.
export const liveFleetReadingsAtom = Atom.family((environmentIdsKey: string) =>
  Atom.make((get): ReadonlyArray<FleetReading> =>
    (environmentIdsKey === "" ? [] : (environmentIdsKey.split("\n") as EnvironmentId[])).map(
      (environmentId) => {
        const result = get(serverEnvironment.liveHostResources({ environmentId, input: {} }));
        const snapshot = result._tag === "Success" ? result.value : null;
        return { environmentId, snapshot, usage: snapshot ? hostUsage(snapshot) : null };
      },
    ),
  ),
);

const SHOWN_PHASES = new Set(["connected", "connecting", "reconnecting", "offline", "error"]);

export interface FleetMachine extends MachineEntry {
  readonly environmentId: EnvironmentId;
  readonly snapshot: HostResourcesSnapshot | null;
  readonly connecting: boolean;
}

export function fleetEnvironmentIdsKey(environments: ReadonlyArray<EnvironmentPresentation>) {
  return environments
    .filter((environment) => environment.connection.phase === "connected")
    .map((environment) => environment.environmentId)
    .toSorted()
    .join("\n");
}

export function fleetMachines(
  environments: ReadonlyArray<EnvironmentPresentation>,
  readings: ReadonlyArray<FleetReading>,
): FleetMachine[] {
  const byId = new Map(readings.map((reading) => [reading.environmentId, reading]));
  return environments
    .filter((environment) => SHOWN_PHASES.has(environment.connection.phase))
    .map((environment) => {
      const phase = environment.connection.phase;
      const reading = phase === "connected" ? byId.get(environment.environmentId) : undefined;
      return {
        environmentId: environment.environmentId,
        label: environment.label,
        snapshot: reading?.snapshot ?? null,
        usage: reading?.usage ?? null,
        reachable: phase === "connected" || phase === "connecting" || phase === "reconnecting",
        connecting: phase === "connecting" || phase === "reconnecting",
      };
    });
}
