import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { expect, it } from "vite-plus/test";

import { moveModelKey, refillArrangedItems, sortProviderModelItems } from "./modelOrdering.ts";

it.each([
  ["a", "c", ["b", "c", "a", "d"]],
  ["d", "b", ["a", "d", "b", "c"]],
  ["a", "gone", ["a", "b", "c", "d"]],
])("moves %s to where %s sits", (active, over, expected) => {
  expect(moveModelKey(["a", "b", "c", "d"], active, over)).toEqual(expected);
});

it("rearranges the shown items and leaves the others in their places", () => {
  expect(refillArrangedItems(["a", "hidden", "b"], ["b", "new", "a"], (item) => item)).toEqual([
    "b",
    "hidden",
    "new",
    "a",
  ]);
});

it("puts dragged models first in their order, above starred ones", () => {
  const claude = ProviderInstanceId.make("claude");
  const items = ["opus", "sonnet", "haiku"].map((slug) => ({ instanceId: claude, slug }));
  const options = { favoriteModelKeys: ["claude:haiku"], groupFavorites: true };
  expect(sortProviderModelItems(items, options).map((item) => item.slug)).toEqual([
    "haiku",
    "opus",
    "sonnet",
  ]);
  expect(
    sortProviderModelItems(items, {
      ...options,
      arrangedKeys: ["claude:sonnet", "claude:haiku"],
    }).map((item) => item.slug),
  ).toEqual(["sonnet", "haiku", "opus"]);
});
