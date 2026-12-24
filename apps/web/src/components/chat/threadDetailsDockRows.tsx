// Fork: the run-context rows an open thread details card shows, so the composer dock can hide
// the chips that would repeat them. Only the card knows which rows fit its density, so it reports
// them; a hover peek does not count, or the dock would shift under a passing pointer.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { createContext, useContext, useLayoutEffect } from "react";
import { create } from "zustand";

export type ThreadDetailsDockRow = "machine" | "workspace" | "branch";

type RowCounts = Partial<Record<ThreadDetailsDockRow, number>>;

const useThreadDetailsDockRowsStore = create<{ byThreadKey: Record<string, RowCounts> }>(() => ({
  byThreadKey: {},
}));

function countRows(threadKey: string, rows: readonly ThreadDetailsDockRow[], delta: 1 | -1) {
  useThreadDetailsDockRowsStore.setState(({ byThreadKey }) => {
    const counts = { ...byThreadKey[threadKey] };
    for (const row of rows) counts[row] = (counts[row] ?? 0) + delta;
    return { byThreadKey: { ...byThreadKey, [threadKey]: counts } };
  });
}

/** True inside a card the user opened, false inside a hover peek. */
export const ThreadDetailsCardPinnedContext = createContext(false);

/** Reports the rows a card section renders while that card is open. */
export function ThreadDetailsDockRowsReport({
  threadRef,
  rows,
}: {
  threadRef: ScopedThreadRef;
  rows: readonly ThreadDetailsDockRow[];
}) {
  const pinned = useContext(ThreadDetailsCardPinnedContext);
  const threadKey = scopedThreadKey(threadRef);
  const rowsKey = pinned ? rows.join() : "";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the dock lives in another subtree; a layout effect hides its chips in the frame the card opens
  useLayoutEffect(() => {
    if (rowsKey === "") return;
    const reported = rowsKey.split(",") as ThreadDetailsDockRow[];
    countRows(threadKey, reported, 1);
    return () => countRows(threadKey, reported, -1);
  }, [threadKey, rowsKey]);
  return null;
}

/** Whether the thread's open details card shows `row`. */
export function useThreadDetailsShowsRow(threadRef: ScopedThreadRef, row: ThreadDetailsDockRow) {
  const threadKey = scopedThreadKey(threadRef);
  return useThreadDetailsDockRowsStore((state) => (state.byThreadKey[threadKey]?.[row] ?? 0) > 0);
}
