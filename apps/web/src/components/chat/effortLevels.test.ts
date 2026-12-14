import { describe, expect, it } from "vite-plus/test";

import { collectEffortLevels, effortLevelLabel, visibleEffortChoices } from "./effortLevels";

const choices = ["low", "medium", "high", "max", "ultra"].map((id) => ({ id, label: id }));
const ids = (levels: ReadonlyArray<{ id: string }>) => levels.map((level) => level.id);

function model(...levels: string[]) {
  return {
    capabilities: {
      optionDescriptors: [
        {
          id: "reasoningEffort",
          label: "Reasoning",
          type: "select" as const,
          options: levels.map((id) => ({ id, label: id })),
        },
      ],
    },
  };
}

describe("visibleEffortChoices", () => {
  it("drops hidden levels but keeps the one in use", () => {
    expect(ids(visibleEffortChoices(choices, ["max", "ultra"], "high"))).toEqual([
      "low",
      "medium",
      "high",
    ]);
    expect(ids(visibleEffortChoices(choices, ["max", "ultra"], "ultra"))).toEqual([
      "low",
      "medium",
      "high",
      "ultra",
    ]);
  });

  it("shows every level when hiding would leave fewer than two", () => {
    expect(visibleEffortChoices(choices, ["low", "medium", "high", "max"], "low")).toBe(choices);
  });
});

it.each([
  ["xhigh", "Extra High", "xHigh"],
  ["persistent", "persistent", "Persistent"],
  ["high", "High", "High"],
])("names %s (%s) as %s", (id, label, shown) => {
  expect(effortLevelLabel({ id, label })).toBe(shown);
});

it("lists each level once across models, weakest first, with unknown levels last", () => {
  expect(
    ids(collectEffortLevels([model("turbo", "high", "low"), model("ultra", "low", "xhigh")])),
  ).toEqual(["low", "high", "xhigh", "ultra", "turbo"]);
});
