import { describe, expect, it } from "vite-plus/test";

import { threadDetailsText } from "./threadDetails.logic.ts";

describe("threadDetailsText", () => {
  it("puts the whole name above the details", () => {
    expect(
      threadDetailsText("Tidy the release notes", [
        ["Project", "demo"],
        ["Machine", "cvm-1"],
      ]),
    ).toBe("Tidy the release notes\n\nProject: demo\nMachine: cvm-1");
  });

  it("leaves out what is not known", () => {
    expect(
      threadDetailsText("Tidy", [
        ["Project", "demo"],
        ["Branch", null],
        ["Usage limits", undefined],
      ]),
    ).toBe("Tidy\n\nProject: demo");
    expect(threadDetailsText("Tidy", [["Branch", null]])).toBe("Tidy");
  });
});
