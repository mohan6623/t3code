import { describe, expect, it } from "vite-plus/test";

import {
  CONTEXT_STRIP_FOLD_STEPS,
  CONTEXT_STRIP_PART_LEVELS,
  DOCK_FOLD_ORDER,
  contextStripFoldAttributes,
  contextStripFoldStepLevel,
  contextStripFoldUsesCollapsedControls,
  resolveContextStripFoldLevel,
  resolveContextStripLabelsCompact,
} from "./BranchToolbar.logic";
import {
  getComposerAttachmentPreviewCounts,
  resolveComposerTimelineInset,
  resolveRestingComposerControlsCollapsedWidth,
  resolveRestingComposerControlsLayout,
  resolveRestingComposerControlsMinimumWidth,
  resolveRestingComposerControlsNaturalWidth,
} from "./composerFooterLayout";

describe("getComposerAttachmentPreviewCounts", () => {
  it("counts every attachment once, as a preview or in +N", () => {
    for (const count of [0, 1, 2, 3, 4, 7]) {
      const { wide, narrow } = getComposerAttachmentPreviewCounts(count);
      expect(wide.visibleCount + wide.overflowCount).toBe(count);
      expect(narrow.visibleCount + narrow.overflowCount).toBe(count);
    }
  });

  it("shows up to three previews when wide, then two and +N so +N is never one", () => {
    expect(getComposerAttachmentPreviewCounts(3).wide).toEqual({
      visibleCount: 3,
      overflowCount: 0,
    });
    expect(getComposerAttachmentPreviewCounts(4).wide).toEqual({
      visibleCount: 2,
      overflowCount: 2,
    });
    expect(getComposerAttachmentPreviewCounts(9).wide).toEqual({
      visibleCount: 2,
      overflowCount: 7,
    });
  });

  it("shows the first preview and +N when narrow", () => {
    expect(getComposerAttachmentPreviewCounts(0).narrow).toEqual({
      visibleCount: 0,
      overflowCount: 0,
    });
    expect(getComposerAttachmentPreviewCounts(1).narrow).toEqual({
      visibleCount: 1,
      overflowCount: 0,
    });
    expect(getComposerAttachmentPreviewCounts(3).narrow).toEqual({
      visibleCount: 1,
      overflowCount: 2,
    });
  });
});

describe("resolveComposerTimelineInset", () => {
  it("keeps timeline padding stable when the model-only strip appears on collapse", () => {
    const expanded = resolveComposerTimelineInset({
      currentInset: 0,
      overlayHeight: 172,
      isResting: false,
    });
    const collapsed = resolveComposerTimelineInset({
      currentInset: expanded,
      overlayHeight: 110,
      isResting: true,
      restingOnlyHeight: 32,
    });
    expect(collapsed).toBe(expanded);
    expect(
      resolveComposerTimelineInset({
        currentInset: collapsed,
        overlayHeight: 172,
        isResting: false,
      }),
    ).toBe(expanded);
  });
});

describe("resolveRestingComposerControlsLayout", () => {
  const base = {
    gap: 4,
    naturalFixedWidth: 149,
    minimumFixedWidth: 105,
    blockWidths: [60, 140],
    overflowWidth: 24,
  };

  it("never hides the cluster below the picker's minimum readable width", () => {
    expect(resolveRestingComposerControlsLayout({ ...base, hostWidth: 132 })).toEqual({
      hiddenCount: 2,
    });
    expect(resolveRestingComposerControlsLayout({ ...base, hostWidth: 0 })).toEqual({
      hiddenCount: 2,
    });
  });

  it("reserves the truncated model name and the overflow menu as the minimum width", () => {
    expect(resolveRestingComposerControlsMinimumWidth(base)).toBe(133);
    expect(resolveRestingComposerControlsLayout({ ...base, hostWidth: 0 })).toEqual({
      hiddenCount: 2,
    });
  });

  it("measures the collapsed controls with the whole model name", () => {
    expect(resolveRestingComposerControlsCollapsedWidth(base)).toBe(177);
  });
});
describe("context strip labels and resting composer controls", () => {
  const stripWidth = 724;
  const labelWidth = 327;
  const chromeWidth = 125;
  const measurement = {
    gap: 4,
    naturalFixedWidth: 96.3828125 + 5 + 4,
    minimumFixedWidth: 52 + 5 + 4,
    blockWidths: [130.6953125, 119.671875],
    overflowWidth: 28,
  };
  const naturalWidth = resolveRestingComposerControlsNaturalWidth(measurement);

  function hostWidth(compact: boolean): number {
    return stripWidth - chromeWidth - (compact ? 0 : labelWidth);
  }

  it("keeps the labels compact when the full controls only fit beside compact labels", () => {
    const layout = resolveRestingComposerControlsLayout({
      ...measurement,
      hostWidth: hostWidth(true),
    });
    expect(layout).toEqual({ hiddenCount: 0 });

    const compact = resolveContextStripLabelsCompact({
      compact: true,
      neededWidth: chromeWidth + labelWidth + naturalWidth,
      availableWidth: stripWidth,
    });
    expect(compact).toBe(true);

    expect(
      resolveRestingComposerControlsLayout({ ...measurement, hostWidth: hostWidth(compact) }),
    ).toEqual(layout);
  });
});

describe("resolveRestingComposerControlsLayout hysteresis", () => {
  const base = {
    gap: 4,
    naturalFixedWidth: 149,
    minimumFixedWidth: 105,
    blockWidths: [60, 140],
    overflowWidth: 24,
  };

  it("settles when the measured picker width jitters below a pixel", () => {
    let layout: { hiddenCount: number } = { hiddenCount: 0 };
    const settled: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      layout = resolveRestingComposerControlsLayout({
        ...base,
        naturalFixedWidth: index % 2 === 0 ? 149 : 149.5,
        hostWidth: 357,
        previous: layout,
      });
      if (index >= 2) settled.push(`${layout.hiddenCount}`);
    }
    expect(new Set(settled).size).toBe(1);
  });
});

describe("progressive composer controls", () => {
  const measurement = {
    gap: 4,
    naturalFixedWidth: 140,
    minimumFixedWidth: 80,
    blockWidths: [80, 140],
    iconOnlyBlockWidths: [40, 60],
    overflowWidth: 24,
  };

  it("settles through fractional label-width changes at each threshold", () => {
    for (const hostWidth of [368, 288, 248]) {
      let previous = resolveRestingComposerControlsLayout({ ...measurement, hostWidth });
      for (let index = 0; index < 10; index += 1) {
        const next = resolveRestingComposerControlsLayout({
          ...measurement,
          hostWidth,
          previous,
          naturalFixedWidth: 140 + (index % 2) * 0.5,
        });
        if (index > 1) expect(next).toEqual(previous);
        previous = next;
      }
    }
  });
});

describe("dock priority order", () => {
  it("folds the timer, then the context labels, the controls, the figures, the name", () => {
    expect(DOCK_FOLD_ORDER).toEqual([
      "cache-timer",
      "workspace-label",
      "context-labels",
      "composer-controls",
      "usage-figures",
      "model-name",
    ]);
    expect(CONTEXT_STRIP_FOLD_STEPS).toEqual([
      "cache-timer",
      "workspace-label",
      "context-labels",
      "usage-figures",
    ]);
  });

  it("sets each fold attribute from its step's level on", () => {
    const attributes = [0, 1, 2, 3, 4].map((level) =>
      Object.entries(contextStripFoldAttributes(level as 0 | 1 | 2 | 3 | 4))
        .filter(([, value]) => value !== undefined)
        .map(([name]) => name),
    );
    expect(attributes).toEqual([
      [],
      ["data-fold-timer"],
      ["data-fold-workspace", "data-fold-timer"],
      ["data-fold-workspace", "data-compact", "data-fold-timer"],
      ["data-fold-workspace", "data-compact", "data-fold-timer", "data-fold-figures"],
    ]);
  });

  it("lets the composer controls fold after the context labels and before the figures", () => {
    expect(contextStripFoldUsesCollapsedControls(0)).toBe(false);
    expect(contextStripFoldUsesCollapsedControls(contextStripFoldStepLevel("context-labels"))).toBe(
      true,
    );
    expect(contextStripFoldUsesCollapsedControls(contextStripFoldStepLevel("usage-figures"))).toBe(
      false,
    );
  });

  it("shows every badge part on the levels between its steps", () => {
    expect(CONTEXT_STRIP_PART_LEVELS).toEqual({
      timer: [0, 0],
      workspace: [0, 1],
      label: [0, 2],
      figures: [0, 3],
    });
  });
});

describe("resolveContextStripFoldLevel", () => {
  const neededWidths = [700, 600, 500, 420] as const;

  it("folds in order as the strip narrows", () => {
    for (const [availableWidth, level] of [
      [700, 0],
      [699, 1],
      [600, 1],
      [599, 2],
      [500, 2],
      [499, 3],
      [420, 3],
      [419, 4],
      [0, 4],
    ] as const) {
      expect(resolveContextStripFoldLevel({ level: 0, neededWidths, availableWidth })).toBe(level);
    }
  });

  it("needs slack before it unfolds a level", () => {
    expect(resolveContextStripFoldLevel({ level: 4, neededWidths, availableWidth: 435 })).toBe(4);
    expect(resolveContextStripFoldLevel({ level: 4, neededWidths, availableWidth: 436 })).toBe(3);
    expect(resolveContextStripFoldLevel({ level: 3, neededWidths, availableWidth: 515 })).toBe(3);
    expect(resolveContextStripFoldLevel({ level: 3, neededWidths, availableWidth: 516 })).toBe(2);
  });

  it("does not flip between levels within a few pixels of a threshold", () => {
    let level = resolveContextStripFoldLevel({ level: 0, neededWidths, availableWidth: 416 });
    for (const availableWidth of [416, 420, 424, 420, 416, 424]) {
      level = resolveContextStripFoldLevel({ level, neededWidths, availableWidth });
      expect(level).toBe(4);
    }
  });
});
