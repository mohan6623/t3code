import { useLayoutEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

export interface ComposerActionRowLayout {
  /**
   * Fork: whether a line of the prompt can run under the actions, which always sit at the
   * bottom right: its last line is long, or it scrolls. The prompt then gets one more line of room below it; until then every
   * line keeps the full width and the last one sits beside the actions.
   */
  readonly needsActionRow: boolean;
  /** The width the actions take from the end of the prompt's last line; null until measured. */
  readonly actionsReserve: number | null;
}

const UNMEASURED_LAYOUT: ComposerActionRowLayout = {
  needsActionRow: false,
  actionsReserve: null,
};

/** The space between the prompt and the actions. */
const ACTIONS_GAP_PX = 8;

interface TextLine {
  readonly top: number;
  readonly bottom: number;
  readonly right: number;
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
        last = { top: rect.top, bottom: rect.bottom, right: rect.right };
      } else if (rect.bottom > last.top + 1) {
        last = {
          top: Math.min(last.top, rect.top),
          bottom: Math.max(last.bottom, rect.bottom),
          right: Math.max(last.right, rect.right),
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

function measureComposerActionRow(row: HTMLElement): ComposerActionRowLayout | null {
  const editor = row.querySelector<HTMLElement>('[data-testid="composer-editor"]');
  const surface = row.closest<HTMLElement>('[data-chat-composer-surface="true"]');
  const actions = surface?.querySelector<HTMLElement>('[data-chat-composer-actions="right"]');
  if (!editor || editor.clientWidth === 0 || !actions) return null;

  // Layout sizes, not client rects: the resting transition moves the actions
  // with a transform, and that must not change the reserved width.
  const footer = actions.parentElement;
  const body = row.parentElement;
  const footerPaddingRight = footer ? Number.parseFloat(getComputedStyle(footer).paddingRight) : 0;
  const footerRight = footer ? Number.parseFloat(getComputedStyle(footer).right) || 0 : 0;
  const bodyPaddingRight = body ? Number.parseFloat(getComputedStyle(body).paddingRight) : 0;
  const actionsFromRowEnd = Math.max(
    0,
    actions.offsetWidth + footerPaddingRight + footerRight - bodyPaddingRight,
  );
  const actionsReserve = Math.ceil(actionsFromRowEnd + ACTIONS_GAP_PX);

  // Any line of a prompt that scrolls can be the one at the bottom, beside the actions.
  if (editor.scrollHeight > editor.clientHeight + 1)
    return { needsActionRow: true, actionsReserve };

  // A prompt that ends on an empty line has its caret beside the actions, clear of them.
  const line = editor.lastElementChild?.textContent === "" ? null : lastTextLine(editor);
  if (line === null) return { needsActionRow: false, actionsReserve };
  const editorStyle = getComputedStyle(editor);
  const contentRight =
    editor.getBoundingClientRect().left +
    editor.clientWidth -
    Number.parseFloat(editorStyle.paddingRight);
  return { needsActionRow: line.right > contentRight - actionsReserve, actionsReserve };
}

/**
 * Measures the prompt row against the actions at its bottom right. `row` is null
 * while the actions are not laid over the prompt row. `enabled` is false while
 * the prompt must stay on one line, as in the resting composer.
 */
export function useComposerActionRow(
  row: HTMLElement | null,
  enabled: boolean,
): ComposerActionRowLayout {
  const [layout, setLayout] = useState(UNMEASURED_LAYOUT);
  const currentRef = useRef(UNMEASURED_LAYOUT);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the prompt row's DOM sizes and text while mounted to lay the actions out
  useLayoutEffect(() => {
    if (!row) return;
    const measure = () => {
      const current = currentRef.current;
      const next = measureComposerActionRow(row);
      if (next === null) return;
      if (
        next.needsActionRow === current.needsActionRow &&
        next.actionsReserve === current.actionsReserve
      ) {
        return;
      }
      currentRef.current = next;
      setLayout(next);
    };
    measure();
    const editor = row.querySelector<HTMLElement>('[data-testid="composer-editor"]');
    const actions = row
      .closest('[data-chat-composer-surface="true"]')
      ?.querySelector<HTMLElement>('[data-chat-composer-actions="right"]');
    const stopObserving = observeResize(
      [row, ...(editor ? [editor] : []), ...(actions ? [actions] : [])],
      measure,
    );
    // Measuring reads layout, so typing measures once per frame, after all of the frame's DOM
    // writes, instead of forcing a layout after each mutation (as useComposerMultilinePrompt).
    let frame: number | null = null;
    const mutationObserver = new MutationObserver(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        measure();
      });
    });
    mutationObserver.observe(row, { childList: true, characterData: true, subtree: true });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      stopObserving();
      mutationObserver.disconnect();
    };
  }, [row]);

  if (!row) return UNMEASURED_LAYOUT;
  return enabled ? layout : { ...layout, needsActionRow: false };
}
