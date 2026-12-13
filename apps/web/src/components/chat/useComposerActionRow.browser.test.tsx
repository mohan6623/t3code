import "~/index.css";

import { useState } from "react";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { holdLastTextLine, useComposerActionRow } from "./useComposerActionRow";

// The composer's shape: a prompt row with the editor, and the actions at the card's bottom right.
function Harness({ paragraphs }: { readonly paragraphs: readonly string[] }) {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const layout = useComposerActionRow(row, true);
  return (
    <div data-chat-composer-surface="true" className="relative w-96 text-sm">
      <div>
        <div ref={setRow}>
          <div data-testid="composer-editor" className="max-h-24 overflow-y-auto leading-6">
            {paragraphs.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
        </div>
      </div>
      <div className="absolute right-0 bottom-0">
        <div data-chat-composer-actions="right" className="h-7 w-24" />
      </div>
      <output data-testid="layout">{layout.needsActionRow ? "row" : "inline"}</output>
    </div>
  );
}

async function layoutFor(paragraphs: readonly string[]) {
  await using screen = await render(<Harness paragraphs={paragraphs} />, { router: false });
  await expect.poll(() => screen.container.querySelector("output")?.textContent).toBeTruthy();
  return screen.container.querySelector("output")?.textContent;
}

it("keeps a short last line beside the actions, even under a full-width line", async () => {
  const wrapped = `${"word ".repeat(20)}end`;
  expect(await layoutFor([wrapped, "short"])).toBe("inline");
});

it("moves the last line down when it would run under the actions", async () => {
  expect(await layoutFor(["w".repeat(60)])).toBe("row");
});

it("keeps the actions below a prompt that scrolls, since any line can reach them", async () => {
  expect(await layoutFor(["one", "two", "three", "four"])).toBe("inline");
  expect(await layoutFor(["one", "two", "three", "four", "five"])).toBe("row");
});

it("needs no extra line when the prompt ends on an empty line", async () => {
  expect(await layoutFor(["w".repeat(60), ""])).toBe("inline");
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
