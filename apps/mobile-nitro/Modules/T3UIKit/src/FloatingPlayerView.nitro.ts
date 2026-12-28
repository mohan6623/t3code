import { Android } from "nitro-core";
import type { View } from "nitro-ui-renderer/hybrids";

export * from "#nitro/FloatingPlayerView";

/**
 * Fork: a small window over a chat that handles like Android's picture in picture. Fills its
 * parent and lets touches beside the window through. The first child is the window's content, laid
 * out at the size it is sharpest; the second is its close button. One finger moves the window, two
 * resize and tilt it, a double tap switches its size, the screen's side tucks it away, and the
 * target at the bottom closes it. Android only.
 */
@Android({ language: "kotlin", implementation: { className: "HybridFloatingPlayerView" } })
export declare class FloatingPlayerView extends View {
  public constructor();
  /** Points the window keeps clear of: the header, and the screen's side cutouts. */
  topInset: number;
  leftInset: number;
  rightInset: number;
  rimColor: string;
  setOnOpen(listener: (() => void) | undefined): void;
  setOnClose(listener: (() => void) | undefined): void;
}
