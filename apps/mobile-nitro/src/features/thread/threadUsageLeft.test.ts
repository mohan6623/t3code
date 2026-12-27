import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import { limitsOnModel } from "./threadUsageLeft.logic.ts";

const provider = (windows: ReadonlyArray<object>) =>
  ({
    driver: "claudeAgent",
    usageLimits: { checkedAt: "2026-12-27T00:00:00.000Z", windows },
  }) as unknown as ServerProvider;

const session = { id: "five_hour", kind: "session", label: "5h", usedPercent: 38 };
const weekly = { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 70 };
const fable = { id: "seven_day_fable", kind: "weekly", label: "Weekly (Fable)", usedPercent: 95 };
const spend = { id: "monthly_spend", kind: "monthly", label: "Extra", usedPercent: 100 };

const ids = (model: string, windows: ReadonlyArray<object>) =>
  limitsOnModel(provider(windows), model).map((window) => window.id);

describe("limitsOnModel", () => {
  it("puts the limit that runs out first in front", () => {
    expect(ids("claude-opus-5-6", [session, weekly])).toEqual(["seven_day", "five_hour"]);
  });

  it("leaves out another model's own limit and the extra-usage cap", () => {
    expect(ids("claude-opus-5-6", [session, fable, spend])).toEqual(["five_hour"]);
    expect(ids("claude-fable-5-2", [session, fable, spend])).toEqual([
      "seven_day_fable",
      "five_hour",
    ]);
  });

  it("shows a spend cap when the account has no other limit", () => {
    expect(ids("claude-opus-5-6", [spend])).toEqual(["monthly_spend"]);
  });
});
