import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";

const MINUTE = 60_000;
/**
 * Fork: Antigravity Gemini implicit cache stays hot for ~2 hours in practice
 * (99% hit at 1h 52m, cold miss by 2h 33m).
 */
const ANTIGRAVITY_GEMINI_CACHE_TTL_MINUTES = 2 * 60;

const WINDOW_KIND_ORDER: Record<ServerProviderUsageWindow["kind"], number> = {
  session: 0,
  weekly: 1,
  monthly: 2,
  other: 3,
};

const ANTIGRAVITY_THIRD_PARTY_PREFIX =
  /^claude\s*(?:&|and)\s*gpt(?:\s*(?:\(shared\)|models))?(?=\s*·|$)/i;

/**
 * Fork: Antigravity exposes separate Gemini and third-party (Claude/GPT)
 * pools. Gemini comes first so the composer badge and popup highlight
 * Antigravity's own models, with variant Gemini buckets next and third-party
 * models ("Others") underneath.
 */
function antigravityFamilyRank(window: Pick<ServerProviderUsageWindow, "id" | "label">): number {
  const id = window.id.toLowerCase();
  const label = window.label.toLowerCase();
  if (/^(3p|claude|gpt)\b/.test(id) || /\b(claude|gpt)\b/.test(label)) return 2;
  if (!id.startsWith("gemini") && !/\bgemini\b/.test(label)) return 3;
  if (id.includes("argon") || id.includes("carbon") || /\b(argon|carbon)\b/.test(label)) {
    return 1;
  }
  return 0;
}

/**
 * Fork: order Antigravity usage windows with Gemini (5-hour, Weekly) first,
 * followed by variant Gemini pools and then third-party models.
 */
export function orderAntigravityWindows(
  windows: readonly ServerProviderUsageWindow[],
): readonly ServerProviderUsageWindow[] {
  return windows.toSorted(
    (left, right) =>
      antigravityFamilyRank(left) - antigravityFamilyRank(right) ||
      WINDOW_KIND_ORDER[left.kind] - WINDOW_KIND_ORDER[right.kind],
  );
}

/**
 * Fork: shorten Antigravity's verbose third-party bucket labels
 * ("Claude and GPT models · …" / "Claude & GPT (shared) · …") to "Others · …".
 */
export function formatUsageWindowLabel(
  provider: Pick<ServerProvider, "driver">,
  window: Pick<ServerProviderUsageWindow, "label">,
): string {
  if (provider.driver !== "antigravity") return window.label;
  return window.label.replace(ANTIGRAVITY_THIRD_PARTY_PREFIX, "Others");
}

/** Cursor bills its own models (Composer, Grok, Auto) from a separate pool. */
function isCursorOwnModel(slug: string | undefined): boolean {
  if (!slug) return false;
  const model = slug.toLowerCase();
  return model === "default" || model.startsWith("composer") || model.startsWith("grok");
}

/**
 * Prompt-cache lifetime in minutes by model family, for harnesses that route
 * to other vendors' APIs: Anthropic's default cache lasts 5 minutes, OpenAI
 * keeps prompts cached for at least 30. Unknown families have no estimate.
 */
function modelFamilyCacheTtlMinutes(modelSlug: string | undefined): number | null {
  const model = modelSlug?.toLowerCase() ?? "";
  if (/claude|anthropic|opus|sonnet|haiku|fable/.test(model)) return 5;
  if (/gpt|openai|codex|(^|\/)o\d/.test(model)) return 30;
  return null;
}

/**
 * Prompt-cache lifetime in minutes. Claude reports the tier its last turn
 * wrote (1 hour on subscriptions, 5 minutes for API keys and subagents);
 * before that report a subscription's hour is assumed. Codex caches for at
 * least 30 minutes. Cursor's own models do not document a cache lifetime.
 */
export function cacheTtlMinutes(
  provider: Pick<ServerProvider, "driver">,
  modelSlug: string | undefined,
  reportedTtlMs: number | undefined,
): number | null {
  switch (provider.driver) {
    case "claudeAgent":
      return reportedTtlMs === undefined ? 60 : Math.round(reportedTtlMs / MINUTE);
    case "codex":
      return 30;
    case "cursor":
      return isCursorOwnModel(modelSlug) ? null : modelFamilyCacheTtlMinutes(modelSlug);
    case "opencode":
      return modelFamilyCacheTtlMinutes(modelSlug);
    case "antigravity":
      // Fork: Antigravity Gemini implicit caching stays hot for ~2 hours;
      // routed Claude (5m) and GPT (30m) models follow their vendor.
      return reportedTtlMs !== undefined
        ? Math.round(reportedTtlMs / MINUTE)
        : (modelFamilyCacheTtlMinutes(modelSlug) ?? ANTIGRAVITY_GEMINI_CACHE_TTL_MINUTES);
    default:
      return null;
  }
}

/** Whole minutes until the cache from the last turn goes cold; full while a turn runs. */
export function cacheMinutesLeft(
  provider: Pick<ServerProvider, "driver">,
  modelSlug: string | undefined,
  reportedTtlMs: number | undefined,
  lastRun: { readonly completedAt: string | null } | null | undefined,
  now: number,
): number | null {
  const ttl = cacheTtlMinutes(provider, modelSlug, reportedTtlMs);
  if (ttl === null || !lastRun) return null;
  if (lastRun.completedAt === null) return ttl;
  const elapsed = (now - Date.parse(lastRun.completedAt)) / MINUTE;
  return Number.isFinite(elapsed) ? Math.max(0, Math.ceil(ttl - elapsed)) : null;
}

/**
 * Fork: compact badge label for the prompt-cache countdown. Keeps minutes up to
 * 60m (matching Claude's 60m tier), and rounds longer windows to whole hours so
 * multi-hour caches like Antigravity's 2h window stay compact.
 */
export function formatCacheMinutes(minutes: number): string {
  return minutes > 60 ? `${Math.ceil(minutes / 60)}h` : `${minutes}m`;
}

/**
 * Fork: why an account shows no usage. Null when the account is fine, or
 * simply has no subscription limits (an API key), which is no problem.
 */
export function accountProblem(
  provider: Pick<ServerProvider, "auth" | "status" | "usageLimits">,
): "Signed out" | "Not working" | "Usage unreadable" | null {
  if (provider.auth.status === "unauthenticated") return "Signed out";
  if (provider.status === "error") return "Not working";
  if (provider.usageLimits?.unavailable?.reason === "probeFailed") return "Usage unreadable";
  return null;
}

/**
 * Fork: the other accounts the usage panel lists. One account going down
 * must not hide the rest; it shows marked instead.
 */
export function otherUsageAccounts<
  Provider extends Pick<
    ServerProvider,
    "instanceId" | "enabled" | "installed" | "auth" | "status" | "usageLimits"
  >,
>(
  providers: readonly Provider[],
  current: Pick<ServerProvider, "instanceId">,
  hasUsableLimits: (provider: Provider) => boolean,
): readonly Provider[] {
  return providers.filter(
    (other) =>
      other.instanceId !== current.instanceId &&
      other.enabled &&
      other.installed &&
      (hasUsableLimits(other) || accountProblem(other) !== null),
  );
}
