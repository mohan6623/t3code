import { describe, expect, it } from "vite-plus/test";

import { splitAttachmentNameTail } from "./composerInlineChip";

describe("splitAttachmentNameTail", () => {
  it("keeps the extension and the characters before it whole", () => {
    expect(splitAttachmentNameTail("checkout-revision-2.pdf")).toEqual([
      "checkout-revisio",
      "n-2.pdf",
    ]);
    expect(splitAttachmentNameTail("archive.tar.gz")).toEqual(["archive.", "tar.gz"]);
  });

  it("keeps the last characters of a name without an extension", () => {
    expect(splitAttachmentNameTail("Makefile-generated")).toEqual(["Makefile-gener", "ated"]);
    expect(splitAttachmentNameTail(".environment")).toEqual([".environ", "ment"]);
  });

  it("leaves short names whole", () => {
    expect(splitAttachmentNameTail("a.pdf")).toEqual(["a.pdf", ""]);
  });
});
