const COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX = 620;
const COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX = 780;
const WIDE_COMPOSER_ATTACHMENT_PREVIEW_LIMIT = 3;

export interface ComposerAttachmentPreviewBand {
  /** Previews shown, from the first attachment. */
  readonly visibleCount: number;
  /** The +N count: every attachment without a preview of its own. */
  readonly overflowCount: number;
}

/**
 * Fork: how many 28px previews sit beside the composer's actions. A wide composer shows up to
 * three, or two and +N from four on, so +N never stands for a single item. A narrow one shows
 * the first and +N. The composer's container width picks the band in CSS.
 */
export function getComposerAttachmentPreviewCounts(count: number): {
  readonly wide: ComposerAttachmentPreviewBand;
  readonly narrow: ComposerAttachmentPreviewBand;
} {
  const wideVisible =
    count <= WIDE_COMPOSER_ATTACHMENT_PREVIEW_LIMIT
      ? count
      : WIDE_COMPOSER_ATTACHMENT_PREVIEW_LIMIT - 1;
  const narrowVisible = Math.min(count, 1);
  return {
    wide: { visibleCount: wideVisible, overflowCount: count - wideVisible },
    narrow: { visibleCount: narrowVisible, overflowCount: count - narrowVisible },
  };
}

export function shouldUseCompactComposerFooter(
  width: number | null,
  options?: { hasWideActions?: boolean },
): boolean {
  const breakpoint = options?.hasWideActions
    ? COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX
    : COMPOSER_FOOTER_COMPACT_BREAKPOINT_PX;
  return width !== null && width < breakpoint;
}

// Fork: a long draft rests too, clamped to one line, so a scroll frees the
// timeline behind it. Only pressing, focusing or typing in the prompt expands it again.
export function shouldUseRestingComposerLayout(input: {
  isExistingThread: boolean;
  isMobileViewport: boolean;
  isScrollCollapsed: boolean;
  hasExpandedChrome: boolean;
  timelineOverflows: boolean;
}): boolean {
  return (
    input.isExistingThread &&
    !input.isMobileViewport &&
    input.timelineOverflows &&
    input.isScrollCollapsed &&
    !input.hasExpandedChrome
  );
}

/**
 * How much taller the empty expanded composer is than its resting row on
 * desktop widths, from the layout classes in ChatComposer: the body loses
 * 8px of top padding, the prompt clamps from min-h-17.5 (70px) to 32px, and
 * the 48px footer leaves flow.
 */
const COMPOSER_RESTING_EXPANSION_MIN_PX = 94;

/** Reserve expansion height because the timeline does not move when footer growth covers its last rows. */
export function resolveComposerTimelineInset(input: {
  currentInset: number;
  overlayHeight: number;
  isResting: boolean;
  restingOnlyHeight?: number;
}): number {
  const overlayHeight = Math.ceil(input.overlayHeight);
  return input.isResting
    ? Math.max(
        input.currentInset,
        overlayHeight +
          (input.currentInset === 0
            ? COMPOSER_RESTING_EXPANSION_MIN_PX - (input.restingOnlyHeight ?? 0)
            : 0),
      )
    : overlayHeight;
}

export function overlayComposerIsResting(input: {
  composerMounted: boolean;
  composerReportedResting: boolean;
}): boolean {
  return input.composerMounted && input.composerReportedResting;
}

export function shouldAnimateComposerRestingTransition(input: {
  hasCompletedInitialLayout: boolean;
  stateChanged: boolean;
  hasInterruptedAnimation: boolean;
}): boolean {
  return input.hasCompletedInitialLayout && (input.stateChanged || input.hasInterruptedAnimation);
}

export function shouldUseCompactComposerPrimaryActions(
  width: number | null,
  options?: { hasWideActions?: boolean },
): boolean {
  if (!options?.hasWideActions) {
    return false;
  }
  return width !== null && width < COMPOSER_FOOTER_WIDE_ACTIONS_COMPACT_BREAKPOINT_PX;
}

export interface RestingComposerControlsMeasurement {
  gap: number;
  /** The model picker with its whole label, plus the separator before it. */
  naturalFixedWidth: number;
  /** The model picker at its minimum truncated width, plus the separator. */
  minimumFixedWidth: number;
  blockWidths: readonly number[];
  overflowWidth: number;
  iconOnlyBlockWidths?: readonly number[];
}

export interface RestingComposerControlsLayout {
  hiddenCount: number;
  iconOnlyCount?: number;
}

function restingComposerControlsWidth(
  input: RestingComposerControlsMeasurement,
  hiddenCount: number,
  fixedWidth = input.naturalFixedWidth,
  iconOnlyCount = 0,
): number {
  const { blockWidths, gap } = input;
  const visibleCount = blockWidths.length - hiddenCount;
  return (
    fixedWidth +
    blockWidths
      .slice(0, visibleCount)
      .reduce(
        (sum, width, index) =>
          sum +
          (index >= blockWidths.length - iconOnlyCount
            ? (input.iconOnlyBlockWidths?.[index] ?? width)
            : width),
        0,
      ) +
    (hiddenCount > 0 ? input.overflowWidth : 0) +
    gap * (visibleCount + (hiddenCount > 0 ? 1 : 0))
  );
}

/** Reserve natural composer width to prevent strip labels from repeatedly expanding into space vacated by
 * hidden controls. */
export function resolveRestingComposerControlsNaturalWidth(
  input: RestingComposerControlsMeasurement,
): number {
  return restingComposerControlsWidth(input, 0);
}

/**
 * Fork: the controls with every block in the "…" menu and the model name whole. The strip
 * folds its own later steps (see DOCK_FOLD_ORDER) only once even this does not fit.
 */
export function resolveRestingComposerControlsCollapsedWidth(
  input: RestingComposerControlsMeasurement,
): number {
  return restingComposerControlsWidth(input, input.blockWidths.length);
}

/**
 * Fork: the narrowest the controls ever get: the model logo, the name truncated to its
 * minimum, and the "…" menu that holds every other control. The strip keeps this much for
 * them, so they never vanish.
 */
export function resolveRestingComposerControlsMinimumWidth(
  input: RestingComposerControlsMeasurement,
): number {
  return restingComposerControlsWidth(input, input.blockWidths.length, input.minimumFixedWidth);
}

const RESTING_CONTROLS_SLACK_PX = 1;

export function resolveRestingComposerControlsLayout(
  input: RestingComposerControlsMeasurement & {
    hostWidth: number;
    previous?: RestingComposerControlsLayout;
  },
): RestingComposerControlsLayout {
  const { blockWidths, hostWidth, previous } = input;
  const iconSteps = input.iconOnlyBlockWidths ? blockWidths.length : 0;
  const previousStep = previous
    ? previous.hiddenCount > 0
      ? iconSteps + Math.min(previous.hiddenCount, blockWidths.length)
      : Math.min(previous.iconOnlyCount ?? 0, iconSteps)
    : 0;
  let step = 0;
  const widthAtStep = (candidate: number, fixedWidth = input.naturalFixedWidth) =>
    restingComposerControlsWidth(
      input,
      Math.max(0, candidate - iconSteps),
      fixedWidth,
      Math.min(candidate, iconSteps),
    );
  // Use 1px slack for natural-width jitter on promotion; demote immediately to avoid clipping or layout
  // flapping.
  while (
    step < iconSteps + blockWidths.length &&
    widthAtStep(step) > hostWidth - (step < previousStep ? RESTING_CONTROLS_SLACK_PX : 0)
  ) {
    step += 1;
  }
  const hiddenCount = Math.max(0, step - iconSteps);
  const iconOnlyCount = Math.min(step, iconSteps);
  // Fork: the controls never hide as a whole. Below this, the model name truncates in the
  // host, and the strip keeps room for its minimum (resolveRestingComposerControlsMinimumWidth).
  return { hiddenCount, ...(input.iconOnlyBlockWidths ? { iconOnlyCount } : {}) };
}

export function resolveScrollToEndClearance(input: {
  overlayHeight: number;
  mainSurfaceTop: number;
  button: { left: number; right: number };
  attachments: ReadonlyArray<{ top: number; left: number; right: number }>;
}): number {
  let contentTop = input.mainSurfaceTop;
  let top = contentTop;
  for (const attachment of input.attachments) {
    contentTop = Math.min(contentTop, attachment.top);
    if (attachment.left < input.button.right && attachment.right > input.button.left) {
      top = Math.min(top, attachment.top);
    }
  }
  return Math.ceil(input.overlayHeight - (top - contentTop));
}
