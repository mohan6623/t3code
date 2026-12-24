// Fork: Antigravity keeps what filled each request's context in its session database, not on ACP.
import * as NodeSqlite from "node:sqlite";

import type { ContextBreakdown } from "@t3tools/contracts/providerRuntime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  antigravityBytes,
  antigravityFields,
  antigravityNumber,
  antigravityText,
} from "../Drivers/antigravityUsageReader.ts";
import { antigravityManagedPath, antigravityProfileRoot } from "./AntigravityProfilePaths.ts";

const NATIVE_SESSION_ID = /^[A-Za-z0-9_-]+$/;
const MAX_GENERATION_BYTES = 32 * 1024 * 1024;

class AntigravityContextReadError extends Schema.TaggedError<AntigravityContextReadError>()(
  "AntigravityContextReadError",
  { cause: Schema.Defect() },
) {}

// The group type on each row; 7 is the conversation and an untyped row is the client's own prompt.
const GROUP_PART: Readonly<Record<number, keyof ContextBreakdown>> = {
  0: "systemPrompt",
  1: "systemPrompt",
  2: "tools",
  3: "rules",
  4: "mcp",
  5: "skills",
  6: "subagents",
};

/** Reads one `gen_metadata` record. Undefined when it holds no token breakdown. */
export function decodeAntigravityContextBreakdown(
  generation: Uint8Array,
): ContextBreakdown | undefined {
  let bytes: Uint8Array | undefined = generation;
  for (const field of [1, 9, 10, 3]) {
    if (bytes === undefined) return undefined;
    bytes = antigravityBytes(antigravityFields(bytes, new Set([field])), field);
  }
  if (bytes === undefined) return undefined;
  const breakdown: Record<keyof ContextBreakdown, number> = {
    systemPrompt: 0,
    tools: 0,
    mcp: 0,
    rules: 0,
    skills: 0,
    subagents: 0,
  };
  for (const entry of antigravityFields(bytes, new Set([1])).get(1) ?? []) {
    if (!(entry instanceof Uint8Array)) continue;
    const group = antigravityFields(entry);
    const part = GROUP_PART[antigravityNumber(group, 2)];
    if (part === undefined) continue;
    let tokens = antigravityNumber(group, 4);
    if (part === "tools") {
      // MCP tools are listed among the built-in ones, named `mcp_<server>_<tool>`.
      for (const child of group.get(5) ?? []) {
        if (!(child instanceof Uint8Array)) continue;
        const tool = antigravityFields(child);
        if (!antigravityText(tool, 1).startsWith("mcp_")) continue;
        const moved = Math.min(tokens, antigravityNumber(tool, 3));
        breakdown.mcp += moved;
        tokens -= moved;
      }
    }
    breakdown[part] += tokens;
  }
  return Object.values(breakdown).some((tokens) => tokens > 0) ? breakdown : undefined;
}

export const readAntigravityContextBreakdown = Effect.fn("readAntigravityContextBreakdown")(
  function* (input: { readonly profileDirectory: string; readonly sessionId: string }) {
    if (!NATIVE_SESSION_ID.test(input.sessionId)) return undefined;
    return yield* Effect.tryPromise({
      try: async () => {
        const root = await antigravityProfileRoot(input.profileDirectory);
        if (root === undefined) return undefined;
        const file = await antigravityManagedPath(
          root,
          ["antigravity-acp", "conversations", `${input.sessionId}.db`],
          "file",
        );
        if (file === undefined) return undefined;
        const database = new NodeSqlite.DatabaseSync(file.path, { readOnly: true });
        try {
          database.exec("PRAGMA busy_timeout = 100");
          const data = database
            .prepare(
              "SELECT CASE WHEN length(data) <= ? THEN data END AS data FROM gen_metadata ORDER BY idx DESC LIMIT 1",
            )
            .get(MAX_GENERATION_BYTES)?.data;
          return data instanceof Uint8Array ? decodeAntigravityContextBreakdown(data) : undefined;
        } finally {
          database.close();
        }
      },
      catch: (cause) => new AntigravityContextReadError({ cause }),
    }).pipe(Effect.orElseSucceed(() => undefined));
  },
);
