import { describe, expect, it } from "vite-plus/test";
import { resolveSelectionActionPosition } from "./selectionActions";

const bounds = { left: 100, top: 50, width: 600, height: 400 };
const viewport = { width: 1000, height: 800 };

describe("resolveSelectionActionPosition", () => {
  it("opens where the pointer released the selection", () => {
    expect(
      resolveSelectionActionPosition({
        bounds,
        selectionRect: { right: 300, bottom: 120 },
        pointer: { x: 420, y: 210 },
        viewport,
      }),
    ).toEqual({ x: 420, y: 210 });
  });

  it("sits just below the end of the last line without a pointer", () => {
    expect(
      resolveSelectionActionPosition({
        bounds,
        selectionRect: { right: 300, bottom: 120 },
        pointer: null,
        viewport,
      }),
    ).toEqual({ x: 300, y: 124 });
  });

  it("keeps a measured toolbar inside the bounds", () => {
    expect(
      resolveSelectionActionPosition({
        bounds,
        selectionRect: null,
        pointer: { x: 690, y: 440 },
        viewport,
        size: { width: 200, height: 30 },
      }),
    ).toEqual({ x: 500, y: 420 });
    expect(
      resolveSelectionActionPosition({
        bounds,
        selectionRect: null,
        pointer: { x: 20, y: 10 },
        viewport,
        size: { width: 200, height: 30 },
      }),
    ).toEqual({ x: 100, y: 50 });
  });

  it("keeps a measured toolbar inside a window narrower than the bounds", () => {
    expect(
      resolveSelectionActionPosition({
        bounds: { left: 0, top: 0, width: 1200, height: 900 },
        selectionRect: null,
        pointer: { x: 990, y: 790 },
        viewport,
        size: { width: 200, height: 30 },
      }),
    ).toEqual({ x: 792, y: 762 });
  });
});
