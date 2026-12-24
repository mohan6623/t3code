import type { IconPack } from "@t3tools/contracts/settings";
import type { IconNode } from "lucide-react";

import { setActiveIconPack } from "./activeIconPack";

let synaraNodes: Promise<ReadonlyMap<string, IconNode>> | null = null;
let wanted: IconPack = "lucide";

async function loadSynaraNodes(): Promise<ReadonlyMap<string, IconNode>> {
  const { mirroredSynaraIcons, synaraIconPaths } = await import("./synaraIcons");
  return new Map(
    Object.entries(synaraIconPaths).map(([name, d]): [string, IconNode] => [
      name,
      [
        [
          "path",
          mirroredSynaraIcons.has(name)
            ? { d, key: name, transform: "matrix(-1 0 0 1 24 0)" }
            : { d, key: name },
        ],
      ],
    ]),
  );
}

/** The pack's outlines load only once someone picks it. */
export async function applyIconPack(pack: IconPack): Promise<void> {
  wanted = pack;
  if (pack === "lucide") return setActiveIconPack(null);
  synaraNodes ??= loadSynaraNodes();
  try {
    const nodes = await synaraNodes;
    if (wanted === pack) setActiveIconPack(nodes);
  } catch {
    // A failed download leaves Lucide's icons up; picking the pack again retries.
    synaraNodes = null;
  }
}
