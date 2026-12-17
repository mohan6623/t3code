import "~/index.css";

import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { cn } from "~/lib/utils";
import { holdLastTextLine, observePromptRowActions } from "./composerPromptRow";

// The composer's shape: a prompt row holding the editor's slot and the actions, laid out by the
// real stylesheet and fed the actions' size by observePromptRowActions.
async function rowFor({
  width,
  lines,
  actionsWidth = 96,
  scrollCap = false,
}: {
  readonly width: number;
  readonly lines: readonly string[];
  readonly actionsWidth?: number;
  readonly scrollCap?: boolean;
}) {
  const screen = await render(
    <div className="text-sm" style={{ width }}>
      <div className="composer-prompt-row" ref={observePromptRowActions}>
        <div className="composer-prompt-slot relative grid">
          <div
            className={cn(
              "composer-tiptap col-start-1 row-start-1 min-h-8 py-1 leading-6 wrap-break-word whitespace-pre-wrap",
              scrollCap && "max-h-12 overflow-y-auto",
            )}
          >
            {lines.map((line, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- fixed fixture lines can repeat and never reorder
              <p key={index}>{line || <br className="ProseMirror-trailingBreak" />}</p>
            ))}
          </div>
        </div>
        <div data-chat-composer-actions="right" className="h-7" style={{ width: actionsWidth }} />
      </div>
    </div>,
    { router: false },
  );
  const row = screen.container.querySelector<HTMLElement>(".composer-prompt-row")!;
  const editor = row.querySelector<HTMLElement>(".composer-tiptap")!;
  const actions = row
    .querySelector<HTMLElement>("[data-chat-composer-actions]")!
    .getBoundingClientRect();
  const read = () => {
    const visible = editor.getBoundingClientRect();
    const glyphs: DOMRect[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.bottom > visible.top + 1 && rect.top < visible.bottom - 1) {
          glyphs.push(rect);
        }
      }
    }
    const covered = glyphs.some(
      (t) =>
        t.left < actions.right &&
        actions.left < t.right &&
        t.top < actions.bottom &&
        actions.top < t.bottom,
    );
    return {
      covered,
      lineCount: new Set(glyphs.map((t) => Math.round(t.top))).size,
      widest: Math.max(...glyphs.map((t) => t.right)) - visible.left,
      height: row.getBoundingClientRect().height,
      lastLineBesideActions: glyphs.some((t) => t.bottom > actions.top && t.top < actions.bottom),
    };
  };
  return { screen, read, cramped: row.hasAttribute("data-cramped") };
}

it("keeps text on every line's full width, wrapping under the actions only when it reaches them", async () => {
  const short = await rowFor({ width: 400, lines: ["Review all three"] });
  expect(short.read()).toMatchObject({ covered: false, lineCount: 1, lastLineBesideActions: true });
  expect(short.read().height).toBe(32);
  await short.screen[Symbol.asyncDispose]();

  // A long paragraph fills each line, the last one included, up to the actions.
  const long = await rowFor({ width: 400, lines: ["word ".repeat(40).trim(), "end"] });
  const longLayout = long.read();
  expect(longLayout).toMatchObject({ covered: false, lastLineBesideActions: true });
  expect(longLayout.widest).toBeGreaterThan(400 - 96);
  await long.screen[Symbol.asyncDispose]();

  // A last line that reaches the actions moves them a line down instead of running under them.
  const full = await rowFor({ width: 400, lines: ["x".repeat(48)] });
  expect(full.read()).toMatchObject({ covered: false, lineCount: 1, lastLineBesideActions: false });
  expect(full.read().height).toBe(56);
  await full.screen[Symbol.asyncDispose]();

  // An empty last line (after Shift+Enter) is the line the actions sit on.
  const newline = await rowFor({ width: 400, lines: ["first", ""] });
  expect(newline.read()).toMatchObject({ covered: false, lineCount: 1 });
  expect(newline.read().height).toBe(56);
  await newline.screen[Symbol.asyncDispose]();
});

it("gives the actions a line of their own when no words fit beside them", async () => {
  const row = await rowFor({ width: 200, lines: ["Hi there"], actionsWidth: 150 });
  expect(row.cramped).toBe(true);
  expect(row.read()).toMatchObject({ covered: false, lastLineBesideActions: false });
  await row.screen[Symbol.asyncDispose]();
});

it("keeps room under a prompt that scrolls, so no line scrolled up is covered", async () => {
  const row = await rowFor({
    width: 300,
    lines: Array.from({ length: 8 }, (_, index) => `line ${index} with some words`),
    scrollCap: true,
  });
  expect(row.read().covered).toBe(false);
  await row.screen[Symbol.asyncDispose]();
});

it("keeps a folded prompt on its last whole line as text arrives and the browser scrolls", async () => {
  await using screen = await render(
    <div data-testid="composer-editor" className="h-6 w-64 overflow-hidden text-sm leading-6">
      <p>first</p>
      <p>second</p>
      <p />
    </div>,
    { router: false },
  );
  const editor = screen.container.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
  const release = holdLastTextLine(editor);
  // Past the empty last line, and on a line boundary, so no other line shows.
  expect(editor.scrollTop).toBe(24);

  // The browser scrolling to a caret between two lines.
  editor.scrollTop = 12;
  await expect.poll(() => editor.scrollTop).toBe(24);

  // Dictated text.
  editor.lastElementChild!.textContent = "third";
  await expect.poll(() => editor.scrollTop).toBe(48);
  release();
});
