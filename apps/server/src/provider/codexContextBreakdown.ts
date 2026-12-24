// Fork: Codex reports only token totals, so what fills its context is estimated from the session file.
import type { ContextBreakdown } from "@t3tools/contracts/providerRuntime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

// The instructions and tools come before the first model call; the largest seen ended at 460 KB.
const SESSION_HEAD_BYTES = 2 * 1024 * 1024;
const CHARACTERS_PER_TOKEN = 4;

const decodeSessionLine = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      type: Schema.String,
      payload: Schema.Struct({
        type: Schema.optional(Schema.String),
        role: Schema.optional(Schema.String),
        base_instructions: Schema.optional(Schema.Unknown),
        content: Schema.optional(Schema.Unknown),
        tools: Schema.optional(Schema.Unknown),
        info: Schema.optional(Schema.Unknown),
      }),
    }),
  ),
);
const decodeBaseInstructions = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));
const decodeContent = Schema.decodeUnknownOption(
  Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) })),
);
const decodeTools = Schema.decodeUnknownOption(
  Schema.Array(
    Schema.StructWithRest(Schema.Struct({ name: Schema.optional(Schema.String) }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  ),
);
const decodeTokenCount = Schema.decodeUnknownOption(
  Schema.Struct({ last_token_usage: Schema.Struct({ input_tokens: Schema.Finite }) }),
);

type Part = keyof ContextBreakdown | "conversation";

function partOfMessage(role: string | undefined, text: string): Part {
  if (role === "user") {
    if (text.startsWith("# AGENTS.md instructions")) return "rules";
    return text.startsWith("<environment_context") ? "systemPrompt" : "conversation";
  }
  if (text.startsWith("<skills_instructions")) return "skills";
  if (text.startsWith("<tools")) return "tools";
  if (text.startsWith("<multi_agent")) return "subagents";
  if (/^<(?:apps_instructions|plugins_instructions|recommended_plugins)/.test(text)) return "mcp";
  return "systemPrompt";
}

/** Sizes the parts sent before the first model call, scaled to the input Codex reported for it. */
export function codexContextBreakdown(sessionHead: string): ContextBreakdown | undefined {
  const characters: Record<Part, number> = {
    systemPrompt: 0,
    tools: 0,
    mcp: 0,
    rules: 0,
    skills: 0,
    subagents: 0,
    conversation: 0,
  };
  let baseInstructions = "";
  let toolsRecorded = false;
  let firstInputTokens: number | undefined;
  for (const line of sessionHead.split("\n")) {
    const entry = Option.getOrUndefined(decodeSessionLine(line));
    if (entry === undefined) continue;
    const { payload } = entry;
    if (entry.type === "session_meta") {
      baseInstructions ||=
        Option.getOrUndefined(decodeBaseInstructions(payload.base_instructions))?.text ?? "";
    } else if (payload.type === "additional_tools") {
      toolsRecorded = true;
      for (const tool of Option.getOrElse(decodeTools(payload.tools), () => [])) {
        characters[tool.name?.startsWith("mcp__") ? "mcp" : "tools"] += JSON.stringify(tool).length;
      }
    } else if (
      payload.type === "message" &&
      (payload.role === "developer" || payload.role === "user")
    ) {
      for (const { text } of Option.getOrElse(decodeContent(payload.content), () => [])) {
        if (text === undefined) continue;
        // Newer models get the base instructions as a message; the header repeats them.
        if (text === baseInstructions) baseInstructions = "";
        characters[partOfMessage(payload.role, text)] += text.length;
      }
    } else if (payload.type === "token_count") {
      firstInputTokens = Option.getOrUndefined(decodeTokenCount(payload.info))?.last_token_usage
        .input_tokens;
      if (firstInputTokens !== undefined) break;
    }
  }
  characters.systemPrompt += baseInstructions.length;
  const estimated =
    Object.values(characters).reduce((sum, count) => sum + count, 0) / CHARACTERS_PER_TOKEN;
  if (estimated === characters.conversation / CHARACTERS_PER_TOKEN) return undefined;
  const scale =
    firstInputTokens !== undefined && firstInputTokens > 0
      ? Math.min(1, firstInputTokens / estimated)
      : 1;
  const tokens = (part: Part) => Math.round((characters[part] / CHARACTERS_PER_TOKEN) * scale);
  return {
    systemPrompt: tokens("systemPrompt"),
    // Older Codex versions leave tool definitions out of the file: they are the unexplained rest.
    tools: toolsRecorded
      ? tokens("tools")
      : tokens("tools") + Math.max(0, Math.round((firstInputTokens ?? 0) - estimated)),
    mcp: tokens("mcp"),
    rules: tokens("rules"),
    skills: tokens("skills"),
    subagents: tokens("subagents"),
  };
}

const decodeThreadPath = Schema.decodeUnknownOption(
  Schema.Struct({ thread: Schema.Struct({ path: Schema.String }) }),
);

/** The session file named by a raw `thread/resume` answer. */
export const codexSessionPath = (response: unknown) =>
  Option.getOrUndefined(decodeThreadPath(response))?.thread.path;

export const readCodexContextBreakdown = Effect.fn("readCodexContextBreakdown")(function* (
  fileSystem: FileSystem.FileSystem,
  sessionPath: string,
) {
  const head = yield* fileSystem
    .stream(sessionPath, { bytesToRead: SESSION_HEAD_BYTES })
    .pipe(Stream.decodeText, Stream.mkString);
  return codexContextBreakdown(head);
});
