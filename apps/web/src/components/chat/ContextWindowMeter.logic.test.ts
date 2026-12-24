// Fork: tests for the context circle helpers upstream removed with the circle.
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";
import {
  contextCategories,
  contextWindowSegments,
  resolveContextWindowModelDisplayName,
  shouldReserveContextWindowMeter,
} from "./ContextWindowMeter.logic";

describe("resolveContextWindowModelDisplayName", () => {
  it("uses the selected model from the exact provider instance", () => {
    const primaryInstanceId = ProviderInstanceId.make("codex");
    const selectedInstanceId = ProviderInstanceId.make("codex-work");
    const modelOptionsByInstance = new Map([
      [
        primaryInstanceId,
        [{ slug: "gpt-5.6-sol", name: "Primary profile model", shortName: "Primary" }],
      ],
      [selectedInstanceId, [{ slug: "gpt-5.6-sol", name: "GPT-5.6 Sol", shortName: "5.6 Sol" }]],
    ]);

    expect(
      resolveContextWindowModelDisplayName(
        {
          instanceId: selectedInstanceId,
          model: "gpt-5.6-sol",
        },
        modelOptionsByInstance,
      ),
    ).toBe("GPT-5.6 Sol");
  });
});

describe("shouldReserveContextWindowMeter", () => {
  const loadingStartedThread = {
    meterEnabled: true,
    detailLoading: true,
    threadStarted: true,
    providerReportsContextWindow: true,
  };

  it("holds the meter's slot while a started thread's detail loads", () => {
    expect(shouldReserveContextWindowMeter(loadingStartedThread)).toBe(true);
  });

  it("reserves while the thread's provider is not in the catalog yet", () => {
    expect(
      shouldReserveContextWindowMeter({
        ...loadingStartedThread,
        providerReportsContextWindow: null,
      }),
    ).toBe(true);
  });
});

describe("contextWindowSegments", () => {
  const usage = (tokens: Partial<Parameters<typeof contextWindowSegments>[0]>) => ({
    usedTokens: 0,
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
    reasoningOutputTokens: null,
    ...tokens,
  });

  it("splits cached and new input, then output and reasoning, in order", () => {
    expect(
      contextWindowSegments(
        usage({
          usedTokens: 87_000,
          inputTokens: 80_000,
          cachedInputTokens: 61_000,
          outputTokens: 7_000,
          reasoningOutputTokens: 3_000,
        }),
      ),
    ).toEqual([
      { kind: "cached", tokens: 61_000 },
      { kind: "input", tokens: 19_000 },
      { kind: "output", tokens: 4_000 },
      { kind: "reasoning", tokens: 3_000 },
    ]);
  });

  it("bounds each subset by its parent and the whole by the used tokens", () => {
    expect(
      contextWindowSegments(
        usage({
          usedTokens: 50,
          inputTokens: 40,
          cachedInputTokens: 90,
          outputTokens: 30,
          reasoningOutputTokens: 5,
        }),
      ),
    ).toEqual([
      { kind: "cached", tokens: 40 },
      { kind: "output", tokens: 10 },
    ]);
  });

  it("shows what no count covers as other, and only the total when nothing is reported", () => {
    expect(contextWindowSegments(usage({ usedTokens: 100, inputTokens: 60 }))).toEqual([
      { kind: "input", tokens: 60 },
      { kind: "other", tokens: 40 },
    ]);
    expect(contextWindowSegments(usage({ usedTokens: 100 }))).toEqual([
      { kind: "other", tokens: 100 },
    ]);
    expect(contextWindowSegments(usage({ usedTokens: 0, inputTokens: 10 }))).toEqual([]);
  });
});

describe("contextCategories", () => {
  it("gives the conversation what the fixed parts leave, never more than is used", () => {
    const breakdown = { systemPrompt: 4_000, tools: 11_000, skills: 0, rules: 12_000 };
    expect(contextCategories({ usedTokens: 100_000, breakdown })).toEqual([
      { kind: "systemPrompt", tokens: 4_000 },
      { kind: "tools", tokens: 11_000 },
      { kind: "rules", tokens: 12_000 },
      { kind: "conversation", tokens: 73_000 },
    ]);
    expect(contextCategories({ usedTokens: 10_000, breakdown })).toEqual([
      { kind: "systemPrompt", tokens: 4_000 },
      { kind: "tools", tokens: 6_000 },
    ]);
    expect(contextCategories({ usedTokens: 10_000, breakdown: null })).toBeNull();
    expect(contextCategories({ usedTokens: 10_000, breakdown: { tools: 0 } })).toBeNull();
  });
});
