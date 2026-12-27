import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { planUsageWindows, remainingPercent, windowLimitsModel } from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

/** The limits of `provider`'s own account that stop `model`, the tightest first. */
export function limitsOnModel(
  provider: Pick<ServerProvider, "driver" | "usageLimits">,
  model: string,
): ReadonlyArray<ServerProviderUsageWindow> {
  const limits = provider.usageLimits;
  if (!limits || limitsNotice(limits) !== null) return [];
  const windows = planUsageWindows(provider.driver, limits.windows).filter(
    (window) =>
      windowLimitsModel(window, model) &&
      (window.modelIds === undefined || window.modelIds.includes(model)) &&
      (window.providerIds === undefined || window.providerIds.includes(model.split("/")[0] ?? "")),
  );
  // Claude's spend cap only covers extra usage once the plan's own limits run out.
  const plan = windows.filter((window) => window.kind === "session" || window.kind === "weekly");
  return [...(plan.length > 0 ? plan : windows)].sort(
    (left, right) => remainingPercent(left) - remainingPercent(right),
  );
}
