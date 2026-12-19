/**
 * Fork: shades fill their cell like the block elements the renderer draws. A font's glyphs stop at
 * its own line height, so the fork's taller rows would leave gaps between shaded rows.
 */

const SHADE_ALPHA = new Map([
  ["░", 0.25],
  ["▒", 0.5],
  ["▓", 0.75],
]);

export interface CellBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function isShadeGlyph(text: string): boolean {
  return SHADE_ALPHA.has(text);
}

/** Draws `text` into its cell and reports whether it was a shade. */
export function drawShadeGlyph(
  context: CanvasRenderingContext2D,
  text: string,
  color: string,
  cell: CellBox,
): boolean {
  const alpha = SHADE_ALPHA.get(text);
  if (alpha === undefined) return false;
  const ratio = context.getTransform().a || 1;
  // Whole device pixels, so neighbouring cells share an edge without a blended seam.
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  const left = snap(cell.left);
  const top = snap(cell.top);
  context.save();
  context.fillStyle = color;
  context.globalAlpha *= alpha;
  context.fillRect(
    left,
    top,
    snap(cell.left + cell.width) - left,
    snap(cell.top + cell.height) - top,
  );
  context.restore();
  return true;
}
