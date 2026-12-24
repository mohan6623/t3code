import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { describe, expect, it } from "vite-plus/test";

import {
  accountProblem,
  cacheMinutesLeft,
  cacheTtlMinutes,
  formatCacheMinutes,
  formatUsageWindowLabel,
  orderAntigravityWindows,
  otherUsageAccounts,
} from "./ComposerUsageStrip.logic";

const provider = (driver: string) => ({ driver: ProviderDriverKind.make(driver) });

describe("cacheTtlMinutes", () => {
  it("uses the cache tier Claude reported, assuming a subscription's hour before one", () => {
    expect(cacheTtlMinutes(provider("claudeAgent"), "claude-opus-5-5", undefined)).toBe(60);
    expect(cacheTtlMinutes(provider("claudeAgent"), "claude-opus-5-5", 5 * 60_000)).toBe(5);
  });

  it("follows the model's vendor through Cursor, OpenCode, and Antigravity", () => {
    expect(cacheTtlMinutes(provider("codex"), "gpt-6.1", undefined)).toBe(30);
    expect(cacheTtlMinutes(provider("cursor"), "claude-sonnet-5-5", undefined)).toBe(5);
    expect(cacheTtlMinutes(provider("cursor"), "gpt-6.1", undefined)).toBe(30);
    expect(cacheTtlMinutes(provider("opencode"), "anthropic/claude-haiku-5-5", undefined)).toBe(5);
    expect(cacheTtlMinutes(provider("antigravity"), "gemini-4-neon", undefined)).toBe(2 * 60);
    expect(cacheTtlMinutes(provider("antigravity"), "antigravity-default", undefined)).toBe(2 * 60);
    expect(cacheTtlMinutes(provider("antigravity"), "claude-opus-5-5", undefined)).toBe(5);
    expect(cacheTtlMinutes(provider("antigravity"), "gpt-6.1", undefined)).toBe(30);
    expect(cacheTtlMinutes(provider("antigravity"), "gemini-4-neon", 15 * 60_000)).toBe(15);
  });

  it("has no estimate where the lifetime is undocumented", () => {
    expect(cacheTtlMinutes(provider("cursor"), "composer-2", undefined)).toBeNull();
    expect(cacheTtlMinutes(provider("cursor"), "gemini-3.8-flash", undefined)).toBeNull();
  });
});

describe("orderAntigravityWindows", () => {
  const win = (
    id: string,
    label: string,
    kind: ServerProviderUsageWindow["kind"],
    usedPercent = 0,
  ): ServerProviderUsageWindow => ({ id, label, kind, usedPercent });

  it("places Gemini 5-hour and Weekly ahead of variant Gemini and third-party pools", () => {
    const ordered = orderAntigravityWindows([
      win("3p-5h", "Claude and GPT models · 5-hour", "session", 0),
      win("gemini-5h", "Gemini Models · 5-hour", "session", 8),
      win("3p-weekly", "Claude and GPT models · Weekly", "weekly", 0),
      win("gemini-argon-wtu-weekly", "Gemini 4 Argon · Weekly", "weekly", 14),
      win("gemini-weekly", "Gemini Models · Weekly", "weekly", 4),
    ]);
    expect(ordered.map((window) => window.id)).toEqual([
      "gemini-5h",
      "gemini-weekly",
      "gemini-argon-wtu-weekly",
      "3p-5h",
      "3p-weekly",
    ]);
  });

  it("matches by label when bucket ids do not use gemini-/3p- prefixes", () => {
    const ordered = orderAntigravityWindows([
      win("pool-a-5h", "Claude and GPT models · 5-hour", "session", 0),
      win("pool-b-5h", "Gemini Models · 5-hour", "session", 8),
      win("pool-a-weekly", "Claude and GPT models · Weekly", "weekly", 0),
      win("pool-b-weekly", "Gemini Models · Weekly", "weekly", 4),
    ]);
    expect(ordered.map((window) => window.id)).toEqual([
      "pool-b-5h",
      "pool-b-weekly",
      "pool-a-5h",
      "pool-a-weekly",
    ]);
  });
});

describe("formatUsageWindowLabel", () => {
  it("shortens Antigravity Claude and GPT labels to Others", () => {
    const ag = provider("antigravity");
    expect(formatUsageWindowLabel(ag, { label: "Claude and GPT models · 5-hour" })).toBe(
      "Others · 5-hour",
    );
    expect(formatUsageWindowLabel(ag, { label: "Claude and GPT models · Weekly" })).toBe(
      "Others · Weekly",
    );
    expect(formatUsageWindowLabel(ag, { label: "Claude & GPT (shared) · 5-hour" })).toBe(
      "Others · 5-hour",
    );
    expect(formatUsageWindowLabel(ag, { label: "Gemini Models · 5-hour" })).toBe(
      "Gemini Models · 5-hour",
    );
    expect(
      formatUsageWindowLabel(provider("cursor"), { label: "Claude and GPT models · 5-hour" }),
    ).toBe("Claude and GPT models · 5-hour");
  });
});

describe("cacheMinutesLeft", () => {
  const completedAt = "2026-10-20T12:00:00.000Z";
  const at = (minutes: number) => Date.parse(completedAt) + minutes * 60_000;

  it("counts down from the last finished turn and holds full while one runs", () => {
    const codex = provider("codex");
    expect(cacheMinutesLeft(codex, "gpt-6.1", undefined, { completedAt: null }, at(50))).toBe(30);
    expect(cacheMinutesLeft(codex, "gpt-6.1", undefined, { completedAt }, at(10.5))).toBe(20);
    expect(cacheMinutesLeft(codex, "gpt-6.1", undefined, { completedAt }, at(45))).toBe(0);
    expect(cacheMinutesLeft(codex, "gpt-6.1", undefined, null, at(1))).toBeNull();
  });
});

describe("formatCacheMinutes", () => {
  it("keeps minutes up to 60m and formats multi-hour windows in whole hours", () => {
    expect(formatCacheMinutes(0)).toBe("0m");
    expect(formatCacheMinutes(5)).toBe("5m");
    expect(formatCacheMinutes(60)).toBe("60m");
    expect(formatCacheMinutes(61)).toBe("2h");
    expect(formatCacheMinutes(718)).toBe("12h");
    expect(formatCacheMinutes(720)).toBe("12h");
  });
});

describe("accountProblem", () => {
  const base = {
    auth: { status: "authenticated" as const },
    status: "ready" as const,
    usageLimits: undefined,
  };

  it("names a signed-out, broken, or unreadable account", () => {
    expect(accountProblem({ ...base, auth: { status: "unauthenticated" } })).toBe("Signed out");
    expect(accountProblem({ ...base, status: "error" })).toBe("Not working");
    expect(
      accountProblem({
        ...base,
        usageLimits: {
          checkedAt: "2026-10-27T00:00:00.000Z",
          windows: [],
          unavailable: { reason: "probeFailed" },
        },
      }),
    ).toBe("Usage unreadable");
  });

  it("sees no problem in a working account, or one without subscription limits", () => {
    expect(accountProblem(base)).toBeNull();
    expect(
      accountProblem({
        ...base,
        usageLimits: {
          checkedAt: "2026-10-27T00:00:00.000Z",
          windows: [],
          unavailable: { reason: "unsupported" },
        },
      }),
    ).toBeNull();
  });
});

describe("otherUsageAccounts", () => {
  const account = (instanceId: string, overrides: Record<string, unknown> = {}) => ({
    instanceId: ProviderInstanceId.make(instanceId),
    enabled: true,
    installed: true,
    auth: { status: "authenticated" as const },
    status: "ready" as const,
    usageLimits: undefined,
    ...overrides,
  });

  it("keeps working accounts and marks broken ones, leaving out the one in use", () => {
    const current = account("claude");
    const working = account("codex");
    const signedOut = account("claudeMaxx", { auth: { status: "unauthenticated" } });
    const plain = account("opencode");
    const disabled = account("cursor", { enabled: false, auth: { status: "unauthenticated" } });
    const result = otherUsageAccounts(
      [current, working, signedOut, plain, disabled],
      current,
      (provider) => provider === working,
    );
    expect(result.map((provider) => provider.instanceId)).toEqual(["codex", "claudeMaxx"]);
  });
});
