import type { IconNode } from "lucide-react";

type IconPackNodes = ReadonlyMap<string, IconNode>;

interface IconPackState {
  nodes: IconPackNodes | null;
  readonly listeners: Set<() => void>;
}

// Vite's dev server prebundles lucide-react with its own copy of this module, so the state
// lives on the global object for both copies to share.
const STATE_KEY = Symbol.for("t3code.icon-pack");
const host = globalThis as { [STATE_KEY]?: IconPackState };
const state = (host[STATE_KEY] ??= { nodes: null, listeners: new Set() });

export const activeIconPack = (): IconPackNodes | null => state.nodes;

export function subscribeIconPack(listener: () => void): () => void {
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

/** Null draws Lucide's own icons. */
export function setActiveIconPack(nodes: IconPackNodes | null): void {
  if (state.nodes === nodes) return;
  state.nodes = nodes;
  for (const listener of state.listeners) listener();
}
