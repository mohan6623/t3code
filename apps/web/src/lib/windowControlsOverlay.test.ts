import { expect, it } from "vite-plus/test";

import { windowFillsScreen } from "./windowControlsOverlay";

const screen = { availWidth: 1536, availHeight: 816 };

it.each([
  // Windows keeps a maximized window's resize border, off screen on every side.
  { label: "maximized on Windows", outerWidth: 1550, outerHeight: 830, fills: true },
  { label: "full screen", outerWidth: 1536, outerHeight: 864, fills: true },
  { label: "snapped to half the screen", outerWidth: 782, outerHeight: 823, fills: false },
  { label: "as wide as the screen but shorter", outerWidth: 1550, outerHeight: 600, fills: false },
])("a window $label fills its screen: $fills", ({ outerWidth, outerHeight, fills }) => {
  expect(windowFillsScreen({ outerWidth, outerHeight, screen })).toBe(fills);
});
