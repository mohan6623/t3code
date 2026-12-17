// Fork: keeps the caret easy to place and in sight in a long prompt. The composer's empty space (its
// padding, and the band beside and under the text where the actions sit) works like the text area.
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isElementOfAnyWindow } from "~/lib/ownerWindow";

/** The prompt fades over its first and last 20px, so a caret is revealed clear of that. */
export const COMPOSER_CARET_ROOM_PX = 24;

/** The caret's line. An empty last line has no break to measure, only the row's spacer. */
function caretLine(view: EditorView, position: number): { top: number; bottom: number } {
  if (view.state.doc.resolve(position).parent.content.size === 0) {
    const { node } = view.domAtPos(position);
    if (isElementOfAnyWindow(node) && node !== view.dom) return node.getBoundingClientRect();
  }
  return view.coordsAtPos(position);
}

/** Scrolls only the editor's own box: a mounting composer must not move the timeline or page. */
export function revealCaret(view: EditorView): void {
  const scroller = view.dom;
  const caret = caretLine(view, view.state.selection.head);
  const box = scroller.getBoundingClientRect();
  // Padding can be reserved for controls drawn over the box, such as mobile pending-answer actions.
  const style = getComputedStyle(scroller);
  const bottom = box.bottom - Math.max(parseFloat(style.paddingBottom), COMPOSER_CARET_ROOM_PX);
  const top = box.top + Math.max(parseFloat(style.paddingTop), COMPOSER_CARET_ROOM_PX);
  if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom;
  else if (caret.top < top) scroller.scrollTop -= top - caret.top;
}

/** ProseMirror reveals every caret but the one on an empty line, which it cannot measure. */
export function revealCaretOnEmptyLine(view: EditorView): boolean {
  if (view.state.selection.$head.parent.content.size > 0) return false;
  revealCaret(view);
  return true;
}

/** The place in the text nearest a point: its end for a point under the last line. */
function positionFromPoint(view: EditorView, x: number, y: number): number {
  const end = Selection.atEnd(view.state.doc).head;
  const box = view.dom.getBoundingClientRect();
  // Under a scrolled prompt the last line can be out of sight, yet the space below still ends it.
  if (y >= Math.min(box.bottom, caretLine(view, end).bottom)) return end;
  const style = getComputedStyle(view.dom);
  const left = box.left + parseFloat(style.paddingLeft) + 1;
  const right = box.right - parseFloat(style.paddingRight) - 1;
  const top = box.top + parseFloat(style.paddingTop) + 1;
  const at = view.posAtCoords({
    left: Math.max(left, Math.min(x, right)),
    top: Math.max(top, y),
  });
  return at?.pos ?? end;
}

/** Places the caret for a press on the empty space; dragging or holding Shift selects from it. */
export function startSelectionFromEmptySpace(view: EditorView, event: MouseEvent): void {
  // The browser would otherwise move focus out of the prompt.
  event.preventDefault();
  const select = (anchor: number, head: number) => {
    const { doc, tr } = view.state;
    const selection = TextSelection.between(doc.resolve(anchor), doc.resolve(head));
    view.dispatch(tr.setSelection(selection).scrollIntoView());
  };
  const pressed = positionFromPoint(view, event.clientX, event.clientY);
  const anchor = event.shiftKey ? view.state.selection.anchor : pressed;
  view.focus();
  select(anchor, pressed);

  const page = view.dom.ownerDocument;
  const drag = (move: MouseEvent) => {
    if (view.isDestroyed || move.buttons !== 1) {
      stop();
      return;
    }
    select(anchor, positionFromPoint(view, move.clientX, move.clientY));
  };
  const stop = () => {
    page.removeEventListener("mousemove", drag);
    page.removeEventListener("mouseup", stop);
  };
  page.addEventListener("mousemove", drag);
  page.addEventListener("mouseup", stop);
}
