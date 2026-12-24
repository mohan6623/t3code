import { describe, expect, it } from "vite-plus/test";

import { codexContextBreakdown } from "./codexContextBreakdown.ts";

const line = (type: string, payload: object) => JSON.stringify({ type, payload });
const message = (role: string, ...texts: ReadonlyArray<string>) =>
  line("response_item", { type: "message", role, content: texts.map((text) => ({ text })) });
const sized = (prefix: string, length: number) => prefix.padEnd(length, "x");
const firstCall = (input_tokens: number) =>
  line("event_msg", { type: "token_count", info: { last_token_usage: { input_tokens } } });

describe("codexContextBreakdown", () => {
  it("sorts the opening records by part, scaled to the input Codex reported", () => {
    const base = sized("You are Codex", 4_000);
    const tool = (name: string, length: number) => {
      const empty = JSON.stringify({ name, description: "" }).length;
      return { name, description: "x".repeat(length - empty) };
    };
    const session = [
      line("session_meta", { base_instructions: { text: base } }),
      line("response_item", {
        type: "additional_tools",
        role: "developer",
        tools: [tool("functions", 8_000), tool("mcp__t3_code", 2_000)],
      }),
      message("developer", base),
      message("developer", sized("<skills_instructions>", 1_200), sized("<permissions", 400)),
      message("developer", sized("<multi_agent_role>", 800)),
      message("user", sized("# AGENTS.md instructions for /repo", 6_000)),
      message("user", sized("Fix the build", 1_600)),
      // 24,000 characters are about 6,000 tokens; Codex counted 3,000.
      firstCall(3_000),
      message("user", sized("# AGENTS.md instructions for /later", 99_000)),
      '{"type":"response_item","payl',
    ].join("\n");
    expect(codexContextBreakdown(session)).toEqual({
      systemPrompt: 550,
      tools: 1_000,
      mcp: 250,
      rules: 750,
      skills: 150,
      subagents: 100,
    });
  });

  it("counts what an older session does not record as tools, and nothing for a foreign file", () => {
    const session = [
      line("session_meta", { base_instructions: { text: sized("You are Codex", 4_000) } }),
      message("user", sized("Fix the build", 400)),
      firstCall(9_100),
    ].join("\n");
    expect(codexContextBreakdown(session)).toMatchObject({ systemPrompt: 1_000, tools: 8_000 });
    expect(codexContextBreakdown("not a session")).toBeUndefined();
  });
});
