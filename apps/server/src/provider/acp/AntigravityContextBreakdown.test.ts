import * as NodeSqlite from "node:sqlite";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { readAntigravityContextBreakdown } from "./AntigravityContextBreakdown.ts";

const varint = (value: number): ReadonlyArray<number> =>
  value < 128 ? [value] : [(value % 128) + 128, ...varint(Math.floor(value / 128))];
const number = (field: number, value: number) => [...varint(field * 8), ...varint(value)];
const bytes = (field: number, body: ReadonlyArray<number>) => [
  ...varint(field * 8 + 2),
  ...varint(body.length),
  ...body,
];
const text = (field: number, value: string) => bytes(field, [...Buffer.from(value)]);
const group = (
  name: string,
  type: number | undefined,
  tokens: number,
  children: ReadonlyArray<readonly [string, number]> = [],
) =>
  bytes(1, [
    ...text(1, name),
    ...(type === undefined ? [] : number(2, type)),
    ...number(4, tokens),
    ...children.flatMap(([child, size]) => bytes(5, [...text(1, child), ...number(3, size)])),
  ]);

describe("readAntigravityContextBreakdown", () => {
  it.effect("reads the latest request's groups and counts MCP tools apart", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const profileDirectory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-agy-ctx-" });
      const conversations = path.join(profileDirectory, "antigravity-acp", "conversations");
      yield* fileSystem.makeDirectory(conversations, { recursive: true });
      const groups = [
        ...group("System Prompt", 1, 3_395),
        ...group("Mcp Tools", 4, 127),
        ...group("Subagents", 6, 606),
        ...group("Skills", 5, 3_264),
        ...group("Rules", 3, 7_724),
        ...group("Unspecified", undefined, 403),
        ...group("Tools", 2, 12_824, [
          ["read_file", 2_800],
          ["mcp_t3-code_tool_search", 1_654],
        ]),
        ...group("Chat Messages", 7, 129_886),
      ];
      const generation = bytes(
        1,
        bytes(9, bytes(10, [...number(1, 158_229), ...bytes(3, groups)])),
      );
      yield* Effect.sync(() => {
        const database = new NodeSqlite.DatabaseSync(path.join(conversations, "session-1.db"));
        database.exec("CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)");
        const insert = database.prepare("INSERT INTO gen_metadata VALUES (?, ?)");
        insert.run(0, Uint8Array.from(bytes(1, text(19, "Gemini"))));
        insert.run(1, Uint8Array.from(generation));
        database.close();
      });
      assert.deepEqual(
        yield* readAntigravityContextBreakdown({ profileDirectory, sessionId: "session-1" }),
        {
          systemPrompt: 3_798,
          tools: 11_170,
          mcp: 1_781,
          rules: 7_724,
          skills: 3_264,
          subagents: 606,
        },
      );
      assert.isUndefined(
        yield* readAntigravityContextBreakdown({ profileDirectory, sessionId: "missing" }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
