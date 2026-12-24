import type { LineAnnotation, SelectedLineRange } from "@pierre/diffs";
import { mSource, msg } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";
import { fileReviewCommentMatches, type ReviewCommentContext } from "~/reviewCommentContext";

export interface FileCommentAnnotationEntry {
  id: string;
  kind: "draft" | "comment";
  startLine: number;
  endLine: number;
  text: string;
  /** Read back from the composer draft rather than written in this view. */
  restored?: true;
}

export interface FileCommentAnnotationGroup {
  entries: FileCommentAnnotationEntry[];
}

export type FileCommentLineAnnotation = LineAnnotation<FileCommentAnnotationGroup>;

let fileCommentSequence = 0;

export function nextFileCommentId(): string {
  fileCommentSequence += 1;
  return `file-comment-${Date.now()}-${fileCommentSequence}`;
}

export function normalizeFileCommentRange(range: SelectedLineRange): {
  startLine: number;
  endLine: number;
} {
  return {
    startLine: Math.min(range.start, range.end),
    endLine: Math.max(range.start, range.end),
  };
}

export function formatFileCommentRange(
  startLine: number,
  endLine: number,
  resolve: MessageResolver = mSource,
): string {
  return startLine === endLine
    ? `L${startLine}`
    : resolve(msg`L${{ start: String(startLine) }} to L${{ end: String(endLine) }}`);
}

export function remapFileCommentAnnotations(
  annotations: ReadonlyArray<FileCommentLineAnnotation>,
): FileCommentLineAnnotation[] {
  return annotations.map((annotation) => ({
    ...annotation,
    metadata: {
      entries: annotation.metadata.entries.map((entry) => {
        const lineCount = entry.endLine - entry.startLine;
        return {
          ...entry,
          endLine: annotation.lineNumber,
          startLine: Math.max(1, annotation.lineNumber - lineCount),
        };
      }),
    },
  }));
}

/**
 * The composer draft's comments on this file. Quotes have no text and are never shown inline.
 * A comment whose code moved or changed is left out: once annotated, the next edit would replace
 * the code it quotes with whatever is on its lines now.
 */
export function restoreFileCommentAnnotations(
  reviewComments: ReadonlyArray<ReviewCommentContext>,
  relativePath: string,
  contents: string,
): FileCommentLineAnnotation[] {
  const entriesByLine = new Map<number, FileCommentAnnotationEntry[]>();
  for (const comment of reviewComments) {
    if (comment.sectionId !== `file:${relativePath}` || comment.text.length === 0) continue;
    if (!fileReviewCommentMatches(comment, contents)) continue;
    const endLine = comment.endIndex + 1;
    const entry: FileCommentAnnotationEntry = {
      id: comment.id,
      kind: "comment",
      startLine: comment.startIndex + 1,
      endLine,
      text: comment.text,
      restored: true,
    };
    const entries = entriesByLine.get(endLine);
    if (entries) entries.push(entry);
    else entriesByLine.set(endLine, [entry]);
  }
  return Array.from(entriesByLine, ([lineNumber, entries]) => ({
    lineNumber,
    metadata: { entries },
  }));
}

const normalizeSelectionWords = (text: string) =>
  text
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

/**
 * Fork: rendered markdown hides its syntax and rewraps lines, so a selection is matched to
 * source lines by the words at its start and end. Null when the words are not found.
 */
export function findSelectionSourceLines(
  contents: string,
  selected: string,
): { startLine: number; endLine: number } | null {
  const sourceLines = contents.split("\n").map(normalizeSelectionWords);
  const selectedLines = selected.split("\n").map(normalizeSelectionWords).filter(Boolean);
  const first = selectedLines[0]?.split(" ");
  const last = selectedLines.at(-1)?.split(" ");
  if (!first || !last) return null;
  const find = (needles: string[], from: number) => {
    for (const needle of needles) {
      const index = sourceLines.findIndex((line, i) => i >= from && line.includes(needle));
      if (index >= 0) return index;
    }
    return -1;
  };
  const start = find(
    [first.join(" "), first.slice(0, 6).join(" "), first.slice(0, 3).join(" ")],
    0,
  );
  if (start < 0) return null;
  const end = find(
    [last.join(" "), last.slice(-6).join(" "), last.slice(-3).join(" "), last.at(-1) ?? ""],
    start,
  );
  return { startLine: start + 1, endLine: (end < 0 ? start : end) + 1 };
}

/** Drafts and the comments still in the prompt; sent or removed ones are not shown or re-added. */
export function promptFileCommentEntries(
  entries: ReadonlyArray<FileCommentAnnotationEntry>,
  promptCommentIds: ReadonlySet<string>,
): FileCommentAnnotationEntry[] {
  return entries.filter((entry) => entry.kind === "draft" || promptCommentIds.has(entry.id));
}
