import { describe, expect, it } from "@effect/vitest";

import { speechPhrases } from "./speechPhrases.ts";

describe("speechPhrases", () => {
  it("adds each project once, spelled the way it is said", () => {
    const added = speechPhrases([
      "IndiaShipments",
      "xerox-shop-print",
      "IndiaShipments",
      "admin/Signet_website",
      "t3",
    ]).slice(speechPhrases([]).length);

    expect(added).toEqual(["India Shipments", "xerox shop print", "admin Signet website"]);
  });
});
