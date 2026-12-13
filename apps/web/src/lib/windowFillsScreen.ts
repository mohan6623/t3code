/** Fork: whether the window is maximized or full screen. Windows reports a maximized one as larger than its screen. */
export function windowFillsScreen(
  view: Pick<Window, "outerWidth" | "outerHeight"> & {
    readonly screen: Pick<Screen, "availWidth" | "availHeight">;
  },
): boolean {
  return view.outerWidth >= view.screen.availWidth && view.outerHeight >= view.screen.availHeight;
}

export const WINDOW_FILLS_SCREEN_CLASS_NAME = "window-fills-screen";
