import {
  normalizeProviderAccentColor,
  resolveProviderInstanceDisplayName,
  shouldShowInstanceBadge,
} from "@t3tools/client-runtime/state/provider-instance-display";
import type { ServerConfig } from "@t3tools/contracts/server";

/** What tells an account from the others of its provider, as thread rows show it. */
export type ProviderBadge = {
  readonly displayName: string;
  readonly accentColor: string | undefined;
  readonly showBadge: boolean;
};

type Provider = ServerConfig["providers"][number];

/** Fork: the model picker and composer name the account a model runs on. */
export function resolveProviderBadge(config: ServerConfig, provider: Provider): ProviderBadge {
  const entry = (candidate: Provider) => {
    const instance: unknown = config.settings?.providerInstances[candidate.instanceId]?.config;
    const agentId =
      typeof instance === "object" &&
      instance !== null &&
      "agentId" in instance &&
      !("source" in instance && instance.source === "local") &&
      typeof instance.agentId === "string"
        ? instance.agentId.trim() || undefined
        : undefined;
    return {
      driverKind: candidate.driver,
      enabled: candidate.enabled,
      acpRegistryAgentId: agentId,
    };
  };
  const accentColor = normalizeProviderAccentColor(provider.accentColor);
  return {
    displayName: resolveProviderInstanceDisplayName(provider),
    accentColor,
    showBadge: shouldShowInstanceBadge(
      { ...entry(provider), accentColor },
      config.providers.map(entry),
    ),
  };
}

export const sameProviderBadge = (left: ProviderBadge | null, right: ProviderBadge | null) =>
  left === right ||
  (left !== null &&
    right !== null &&
    left.displayName === right.displayName &&
    left.accentColor === right.accentColor &&
    left.showBadge === right.showBadge);
