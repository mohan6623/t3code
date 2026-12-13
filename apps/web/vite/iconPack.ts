import * as NodeURL from "node:url";

import type { Plugin } from "vite-plus";

const FORK_CREATE_ICON = NodeURL.fileURLToPath(
  new URL("../src/lib/iconPack/createLucideIcon.tsx", import.meta.url),
);

/**
 * Fork: lucide-react builds every icon with one factory. Swapping that module lets the "Icon pack"
 * setting redraw them all, so upstream's imports stay untouched.
 */
export function iconPackPlugin(): Plugin {
  return {
    name: "t3code:icon-pack",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer || !source.endsWith("/createLucideIcon.js")) return null;
      return /[/\\]lucide-react[/\\]dist[/\\]esm[/\\]/.test(importer) ? FORK_CREATE_ICON : null;
    },
  };
}
