import * as NodeAssert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  buildCodexAdditionalContext,
  buildCodexRepositoriesContext,
  CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES,
} from "./CodexDeveloperInstructions.ts";

describe("buildCodexAdditionalContext", () => {
  describe.each([
    { model: "custom-model", modelName: "Custom 🦊 Model", reasoningEffort: "xhigh" },
  ])("with runtime $model", (runtime) => {
    it.each([{ browser: true, device: true }])(
      "keeps every entry within Codex's per-entry cap with tools %j",
      (availability) => {
        const context = buildCodexAdditionalContext(runtime, availability);

        for (const [key, entry] of Object.entries(context)) {
          // Codex counts ceil(UTF-8 bytes / 4) tokens, excluding keys and wrappers.
          const bytes = Buffer.byteLength(entry.value, "utf8");
          const limit = CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES;
          NodeAssert.ok(
            bytes <= limit,
            `${key}: ${bytes} UTF-8 bytes exceeds Codex's ${limit}-byte per-entry cap by ${bytes - limit} bytes; split the instructions into separate entries to avoid silent truncation`,
          );
        }
      },
    );
  });
});

describe("buildCodexRepositoriesContext", () => {
  it("sends only the repository list, and nothing outside a multi-repo workspace", () => {
    const context = buildCodexRepositoriesContext([{ relativePath: "api", name: "api" }]);
    NodeAssert.deepStrictEqual(Object.keys(context ?? {}), ["t3_code_repositories"]);
    NodeAssert.match(context!.t3_code_repositories!.value, /^<workspace_repositories>/);
    NodeAssert.strictEqual(buildCodexRepositoriesContext([]), undefined);
    NodeAssert.strictEqual(buildCodexRepositoriesContext(undefined), undefined);
  });
});
