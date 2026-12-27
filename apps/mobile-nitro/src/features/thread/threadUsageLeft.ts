import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import {
  hasProviderUsageLimits,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { msg } from "gt-i18n";

import { useMessages } from "../../i18n/messages.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { useThreadPicks } from "../modelPicker/ModelPicker.tsx";
import { limitsOnModel } from "./threadUsageLeft.logic.ts";

/**
 * Fork: what the account the thread's next message runs on has left, for the thread's header and
 * its menu. Null when no account of that provider reports limits.
 */
export function useThreadUsageLeft(ref: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}): { readonly tightest: string | null; readonly summary: string | null } | null {
  const m = useMessages();
  const { config, selection } = useThreadPicks(ref);
  const showUsed = useAtomValue(preferencesAtom, (preferences) => preferences.usageLimitsShowUsed);
  const provider = config?.providers.find(
    (candidate) => candidate.instanceId === selection?.instanceId,
  );
  if (!config || !selection || !provider) return null;
  if (!hasProviderUsageLimits(provider.driver, config.providers, config.usageLimitSources ?? [])) {
    return null;
  }
  const windows = limitsOnModel(provider, selection.model);
  const label = (window: ServerProviderUsageWindow) => {
    const remaining = remainingPercent(window);
    return showUsed
      ? m(msg`${{ used: usageLimitDisplayPercent(remaining, true) }}% used`)
      : m(msg`${{ remaining }}% left`);
  };
  const [tightest] = windows;
  return {
    tightest: tightest === undefined ? null : label(tightest),
    summary:
      windows.length === 0
        ? null
        : windows.map((window) => `${window.label}: ${label(window)}`).join(" · "),
  };
}
