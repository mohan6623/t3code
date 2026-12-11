import { describe, expect, it } from "vite-plus/test";

import { keepUnknownSettings } from "./keepUnknownSettings.ts";

describe("keepUnknownSettings", () => {
  const known = new Set(["theme", "fontSize"]);

  it("keeps settings only another build knows", () => {
    expect(
      keepUnknownSettings({ theme: "dark" }, { theme: "light", layout: { columns: 2 } }, known),
    ).toEqual({ layout: { columns: 2 }, theme: "dark" });
  });

  it("lets a known setting this build reset to its default disappear", () => {
    expect(keepUnknownSettings({}, { fontSize: 14 }, known)).toEqual({});
  });

  it("writes only what it knows when nothing usable is stored", () => {
    expect(keepUnknownSettings({ theme: "dark" }, undefined, known)).toEqual({ theme: "dark" });
    expect(keepUnknownSettings({ theme: "dark" }, ["layout"], known)).toEqual({ theme: "dark" });
  });
});
