import { FloatingPlayerView } from "app-t3uikit";
import { type ReactNode, useCallback, useLayoutEffect, useRef } from "react";
import { registerView, type SharedViewProps, viewPropsSetters } from "nitro-ui-renderer";

interface NativeProps extends SharedViewProps {
  topInset?: number;
  leftInset?: number;
  rightInset?: number;
  rimColor?: string;
}

declare module "nitro-ui-renderer" {
  interface ViewDefinitionMap {
    FloatingPlayerView: { view: FloatingPlayerView; props: NativeProps };
  }
}

const NativeFloatingPlayer = registerView("FloatingPlayerView", () => new FloatingPlayerView(), {
  ...viewPropsSetters,
  topInset: (view, value) => {
    view.topInset = value ?? 0;
  },
  leftInset: (view, value) => {
    view.leftInset = value ?? 0;
  },
  rightInset: (view, value) => {
    view.rightInset = value ?? 0;
  },
  rimColor: (view, value) => {
    view.rimColor = value ?? "";
  },
});

const FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

/**
 * Fork: a window over the screen that handles like Android's picture in picture. Pass its content,
 * laid out at its sharpest size, then its close button. Android only.
 */
export function FloatingPlayer(props: {
  readonly insets: { readonly top: number; readonly left: number; readonly right: number };
  readonly rimColor: string;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const handlers = useRef(props);
  useLayoutEffect(() => {
    handlers.current = props;
  });
  const ref = useCallback((view: FloatingPlayerView | null) => {
    if (view === null) return;
    view.setOnOpen(() => handlers.current.onOpen());
    view.setOnClose(() => handlers.current.onClose());
    return () => {
      view.setOnOpen(undefined);
      view.setOnClose(undefined);
    };
  }, []);
  return (
    <NativeFloatingPlayer
      ref={ref}
      layout={FILL}
      topInset={props.insets.top}
      leftInset={props.insets.left}
      rightInset={props.insets.right}
      rimColor={props.rimColor}
    >
      {props.children}
    </NativeFloatingPlayer>
  );
}
