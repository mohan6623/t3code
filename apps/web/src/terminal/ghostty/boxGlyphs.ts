/**
 * Fork: box-drawing and block characters drawn from the cell's own edges, as Ghostty does.
 * A font's glyphs stop at its own line height, so taller rows would leave gaps in every border.
 */

type Arms = readonly [up: number, right: number, down: number, left: number];

type BoxGlyph =
  | { readonly kind: "lines"; readonly arms: Arms; readonly rounded: boolean }
  | { readonly kind: "block"; readonly rects: readonly Rect[]; readonly alpha: number };

/** Fractions of the cell: left, top, right, bottom. */
type Rect = readonly [left: number, top: number, right: number, bottom: number];

export interface CellBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const GLYPHS = new Map<string, BoxGlyph>();

// Arms are up, right, down, left: 0 none, 1 light, 2 heavy.
const LINES =
  "─0101 ━0202 │1010 ┃2020 ┌0110 ┏0220 ┐0011 ┓0022 └1100 ┗2200 ┘1001 ┛2002 " +
  "├1110 ┣2220 ┤1011 ┫2022 ┬0111 ┳0222 ┴1101 ┻2202 ┼1111 ╋2222 " +
  "╴0001 ╵1000 ╶0100 ╷0010 ╸0002 ╹2000 ╺0200 ╻0020";
for (const entry of LINES.split(" ")) {
  const [char = "", ...arms] = entry;
  GLYPHS.set(char, {
    kind: "lines",
    arms: arms.map(Number) as unknown as Arms,
    rounded: false,
  });
}
for (const entry of "╭0110 ╮0011 ╰1100 ╯1001".split(" ")) {
  const [char = "", ...arms] = entry;
  GLYPHS.set(char, { kind: "lines", arms: arms.map(Number) as unknown as Arms, rounded: true });
}

function block(char: string, rects: readonly Rect[], alpha = 1): void {
  GLYPHS.set(char, { kind: "block", rects, alpha });
}
// U+2581-2588 fill eighths from the bottom, U+2589-258F from the left.
for (let eighths = 1; eighths <= 8; eighths += 1) {
  block(String.fromCharCode(0x2580 + eighths), [[0, 1 - eighths / 8, 1, 1]]);
  if (eighths < 8) block(String.fromCharCode(0x2590 - eighths), [[0, 0, eighths / 8, 1]]);
}
block("▀", [[0, 0, 1, 0.5]]);
block("▐", [[0.5, 0, 1, 1]]);
block("▔", [[0, 0, 1, 0.125]]);
block("▕", [[0.875, 0, 1, 1]]);
block("░", [[0, 0, 1, 1]], 0.25);
block("▒", [[0, 0, 1, 1]], 0.5);
block("▓", [[0, 0, 1, 1]], 0.75);

const UPPER_LEFT: Rect = [0, 0, 0.5, 0.5];
const UPPER_RIGHT: Rect = [0.5, 0, 1, 0.5];
const LOWER_LEFT: Rect = [0, 0.5, 0.5, 1];
const LOWER_RIGHT: Rect = [0.5, 0.5, 1, 1];
block("▖", [LOWER_LEFT]);
block("▗", [LOWER_RIGHT]);
block("▘", [UPPER_LEFT]);
block("▙", [UPPER_LEFT, LOWER_LEFT, LOWER_RIGHT]);
block("▚", [UPPER_LEFT, LOWER_RIGHT]);
block("▛", [UPPER_LEFT, UPPER_RIGHT, LOWER_LEFT]);
block("▜", [UPPER_LEFT, UPPER_RIGHT, LOWER_RIGHT]);
block("▝", [UPPER_RIGHT]);
block("▞", [UPPER_RIGHT, LOWER_LEFT]);
block("▟", [UPPER_RIGHT, LOWER_LEFT, LOWER_RIGHT]);

export function isBoxGlyph(text: string): boolean {
  return GLYPHS.has(text);
}

/** Draws `text` into its cell and reports whether it was one of these characters. */
export function drawBoxGlyph(
  context: CanvasRenderingContext2D,
  text: string,
  color: string,
  cell: CellBox,
): boolean {
  const glyph = GLYPHS.get(text);
  if (!glyph) return false;
  const ratio = context.getTransform().a || 1;
  // Whole device pixels, so neighbouring cells share an edge without a blended seam.
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  const left = snap(cell.left);
  const right = snap(cell.left + cell.width);
  const top = snap(cell.top);
  const bottom = snap(cell.top + cell.height);

  context.save();
  context.fillStyle = color;
  if (glyph.kind === "block") {
    context.globalAlpha *= glyph.alpha;
    for (const [x0, y0, x1, y1] of glyph.rects) {
      const rectLeft = snap(left + (right - left) * x0);
      const rectTop = snap(top + (bottom - top) * y0);
      context.fillRect(
        rectLeft,
        rectTop,
        snap(left + (right - left) * x1) - rectLeft,
        snap(top + (bottom - top) * y1) - rectTop,
      );
    }
    context.restore();
    return true;
  }

  const light = Math.max(1, Math.round((cell.height * ratio) / 18)) / ratio;
  const [up, rightArm, down, leftArm] = glyph.arms;
  // The light stroke's own box: every arm starts from it, so joints are always filled.
  const strokeLeft = snap((left + right - light) / 2);
  const strokeTop = snap((top + bottom - light) / 2);
  if (glyph.rounded) {
    const x = strokeLeft + light / 2;
    const y = strokeTop + light / 2;
    const radius = Math.min(right - left, bottom - top) / 2;
    const endX = rightArm > 0 ? right : left;
    const endY = down > 0 ? bottom : top;
    context.strokeStyle = color;
    context.lineWidth = light;
    context.beginPath();
    context.moveTo(x, endY);
    context.arcTo(x, y, endX, y, radius);
    context.lineTo(endX, y);
    context.stroke();
    context.restore();
    return true;
  }
  const heavy = Math.max(up, rightArm, down, leftArm) === 2;
  const thickness = heavy ? light * 2 : light;
  const x = heavy ? snap(strokeLeft - light / 2) : strokeLeft;
  const y = heavy ? snap(strokeTop - light / 2) : strokeTop;
  if (leftArm > 0 || rightArm > 0) {
    const from = leftArm > 0 ? left : x;
    context.fillRect(from, y, (rightArm > 0 ? right : x + thickness) - from, thickness);
  }
  if (up > 0 || down > 0) {
    const from = up > 0 ? top : y;
    context.fillRect(x, from, thickness, (down > 0 ? bottom : y + thickness) - from);
  }
  context.restore();
  return true;
}
