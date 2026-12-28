import {
  type ContextWindowSnapshot,
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";

/** Fork: the thread's context window, as web's composer circle reads it. */
export function threadContextWindow(
  projection: ThreadStructure | null,
): ContextWindowSnapshot | null {
  if (projection === null) return null;
  const providerThread = projection.providerThreads.find(
    ({ id }) => id === projection.thread.activeProviderThreadId,
  );
  return deriveLatestContextWindowSnapshot(
    projection.visibleTurnItems,
    latestProviderTurnTokenUsage(keptProviderTurns(projection), projection, providerThread),
    providerThread,
  );
}

/** The whole percentage left, or null while the harness reports no limit. */
export function threadContextLeft(projection: ThreadStructure | null): number | null {
  const left = threadContextWindow(projection)?.remainingPercentage ?? null;
  return left === null ? null : Math.round(left);
}

/** A share of the context limit: one decimal below 10%, none above. */
export function formatContextShare(tokens: number, limit: number | null): string | null {
  if (limit === null || limit <= 0) return null;
  const share = (tokens / limit) * 100;
  return `${share < 10 ? share.toFixed(1).replace(/\.0$/, "") : Math.round(share)}%`;
}
