// Fork: the composer's prompt row lays the prompt and its actions out in CSS (.composer-prompt-row
// in index.css). This feeds it the actions' size, and keeps a resting prompt on its last line.
import { observeResize } from "~/lib/observeResize";

interface TextLine {
  readonly top: number;
  readonly bottom: number;
}

/** The last line holding text or inline chips; null for an empty prompt. */
function lastTextLine(editor: HTMLElement): TextLine | null {
  // Measure only the text and inline chips. A range over the whole editor
  // also covers the full-width paragraph boxes.
  let last: TextLine | null = null;
  const range = document.createRange();
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) =>
      node.nodeType === Node.TEXT_NODE
        ? NodeFilter.FILTER_ACCEPT
        : (node as Element).getAttribute("contenteditable") === "false"
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP,
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    range.selectNode(node);
    for (const rect of range.getClientRects()) {
      if (rect.width === 0) continue;
      if (last === null || rect.top >= last.bottom - 1) {
        last = { top: rect.top, bottom: rect.bottom };
      } else if (rect.bottom > last.top + 1) {
        last = {
          top: Math.min(last.top, rect.top),
          bottom: Math.max(last.bottom, rect.bottom),
        };
      }
    }
  }
  return last;
}

/** Centres the last line of text in an editor one line tall, past any trailing empty line. */
function revealLastTextLine(editor: HTMLElement): void {
  const line = lastTextLine(editor);
  if (line === null) return;
  const box = editor.getBoundingClientRect();
  // Centres, not edges: a text rect is the font's height, which is shorter than its line.
  const offset = (line.top + line.bottom - box.top - box.bottom) / 2;
  // Less than a pixel is the browser rounding the scroll position, not another line.
  if (Math.abs(offset) >= 1) editor.scrollTop += offset;
}

/**
 * Fork: keeps the folded prompt on its last whole line until the returned cleanup runs. Dictation
 * adds text, the window rewraps it, and the browser scrolls to the caret, all while folded.
 */
export function holdLastTextLine(editor: HTMLElement): () => void {
  const reveal = () => revealLastTextLine(editor);
  reveal();
  editor.addEventListener("scroll", reveal);
  const mutations = new MutationObserver(reveal);
  mutations.observe(editor, { childList: true, characterData: true, subtree: true });
  const stopResize = observeResize([editor], reveal);
  return () => {
    editor.removeEventListener("scroll", reveal);
    mutations.disconnect();
    stopResize();
  };
}

/** The space between the prompt's last word and the actions. */
const ACTIONS_GAP_PX = 8;
/** Actions up to this tall centre on a line of text without meeting the line above it. */
const ONE_LINE_ACTIONS_PX = 28;
/** How much shorter than taller actions the last line may be and still clear the line above. */
const LAST_LINE_INSET_PX = 4;
/** Narrower than this beside the actions, the prompt gives them a line of their own. */
const MIN_PROMPT_BESIDE_ACTIONS_PX = 80;

/**
 * Fork: gives the prompt row the actions' width and height as CSS variables, and marks it
 * cramped when a few words no longer fit beside them. Runs on resize only, never per keystroke.
 */
export function observePromptRowActions(row: HTMLElement | null): (() => void) | undefined {
  if (!row) return undefined;
  const actions = row.querySelector<HTMLElement>(":scope > [data-chat-composer-actions]");
  if (!actions) return undefined;
  const measure = () => {
    const reserve = actions.offsetWidth + ACTIONS_GAP_PX;
    const height = actions.offsetHeight;
    row.style.setProperty("--composer-actions-reserve", `${reserve}px`);
    row.style.setProperty("--composer-actions-block-size", `${height}px`);
    row.style.setProperty(
      "--composer-last-line-size",
      height > ONE_LINE_ACTIONS_PX ? `${height - LAST_LINE_INSET_PX}px` : "0px",
    );
    // Zero where scrollbars overlay the text, as on phones.
    const editor = row.querySelector<HTMLElement>(".composer-tiptap");
    if (editor && !row.hasAttribute("data-resting")) {
      row.style.setProperty(
        "--composer-scrollbar-gutter",
        `${editor.offsetWidth - editor.clientWidth}px`,
      );
    }
    row.toggleAttribute("data-cramped", row.clientWidth - reserve < MIN_PROMPT_BESIDE_ACTIONS_PX);
  };
  measure();
  return observeResize([row, actions], measure);
}
