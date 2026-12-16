import "~/index.css";

import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { holdLastTextLine } from "./composerPromptRow";

// The composer's shape: the named container, then a prompt row holding the editor and actions.
async function rowFor({
  width,
  text,
  actionsWidth = 96,
  ...flags
}: {
  readonly width: number;
  readonly text: string;
  readonly actionsWidth?: number;
  readonly compact?: boolean;
  readonly media?: boolean;
  readonly split?: boolean;
}) {
  const screen = await render(
    <div className="@container/composer-surface text-sm" style={{ width }}>
      <div
        className="composer-prompt-row"
        data-empty={text === "" ? "" : undefined}
        data-compact={flags.compact ? "" : undefined}
        data-media={flags.media ? "" : undefined}
        data-split={flags.split ? "" : undefined}
      >
        <div className="composer-prompt-slot">
          <div
            data-testid="composer-editor"
            className="leading-6 wrap-anywhere whitespace-pre-wrap"
          >
            {text}
          </div>
        </div>
        <div
          data-testid="actions"
          className="ms-auto h-7 shrink-0"
          style={{ width: actionsWidth }}
        />
      </div>
    </div>,
    { router: false },
  );
  const editor = screen.container.querySelector<HTMLElement>('[data-testid="composer-editor"]')!;
  const actions = screen.container.querySelector<HTMLElement>('[data-testid="actions"]')!;
  const a = editor.getBoundingClientRect();
  const b = actions.getBoundingClientRect();
  const overlaps = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return { overlaps, inline: b.top < a.bottom, screen };
}

it("keeps a short prompt beside the actions and wraps the actions under a long one", async () => {
  const short = await rowFor({ width: 400, text: "Review all three" });
  expect(short).toMatchObject({ overlaps: false, inline: true });
  await short.screen[Symbol.asyncDispose]();
  const long = await rowFor({ width: 400, text: "word ".repeat(60) });
  expect(long).toMatchObject({ overlaps: false, inline: false });
  await long.screen[Symbol.asyncDispose]();
  const url = await rowFor({ width: 400, text: `https://example.com/${"a".repeat(200)}` });
  expect(url).toMatchObject({ overlaps: false, inline: false });
  await url.screen[Symbol.asyncDispose]();
});

it("puts the actions on their own row for a split prompt", async () => {
  const split = await rowFor({ width: 700, text: "one", split: true });
  expect(split).toMatchObject({ overlaps: false, inline: false });
  await split.screen[Symbol.asyncDispose]();
});

it("splits narrow composers with Compact, and with Compact and attachments below 512px", async () => {
  for (const [width, flags, inline] of [
    [600, { compact: true, media: true }, true],
    [500, { compact: true, media: true }, false],
    [500, { compact: true }, true],
    [340, { compact: true }, false],
    [370, {}, true],
    [300, {}, false],
  ] as const) {
    const row = await rowFor({ width, text: "Hi", actionsWidth: 120, ...flags });
    expect({ width, overlaps: row.overlaps, inline: row.inline }).toEqual({
      width,
      overlaps: false,
      inline,
    });
    await row.screen[Symbol.asyncDispose]();
  }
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
