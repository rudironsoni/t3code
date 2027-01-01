import type { DiffReviewFile } from "./diffReviewComment.ts";
import { GIT_IGNORED_WHITESPACE } from "./whitespaceChanges.ts";

// Mirrors Pierre's splitFileContents so line counts match its hydration.
function splitDiffFileLines(contents: string): ReadonlyArray<string> {
  const lines: string[] = [];
  let start = 0;
  for (let end = contents.indexOf("\n"); end !== -1; end = contents.indexOf("\n", start)) {
    lines.push(contents.slice(start, end + 1));
    start = end + 1;
  }
  if (start < contents.length) lines.push(contents.slice(start));
  return lines;
}

// Whitespace-insensitive: `git diff -w` prints context lines from only one side.
function sameLine(patchLine: string | undefined, fileLine: string | undefined): boolean {
  return (
    patchLine !== undefined &&
    fileLine !== undefined &&
    (patchLine === fileLine ||
      patchLine.replace(GIT_IGNORED_WHITESPACE, "") ===
        fileLine.replace(GIT_IGNORED_WHITESPACE, ""))
  );
}

function hunkSideEnd(start: number, count: number): number {
  return start - (count === 0 ? 0 : 1) + count;
}

function hunkSideMatches(
  patchLines: ReadonlyArray<string>,
  patchIndex: number,
  fileLines: ReadonlyArray<string>,
  start: number,
  count: number,
): boolean {
  const fileIndex = hunkSideEnd(start, count) - count;
  for (let offset = 0; offset < count; offset++) {
    if (!sameLine(patchLines[patchIndex + offset], fileLines[fileIndex + offset])) return false;
  }
  return true;
}

// Pierre hydrates a partial patch by trusting its hunk positions, so contents that
// changed since the patch was computed make it render corrupt hunks or throw.
export function reproducesPatch(
  fileDiff: DiffReviewFile,
  oldContents: string,
  newContents: string,
): boolean {
  const lastHunk = fileDiff.hunks.at(-1);
  if (lastHunk === undefined) return true;
  const oldLines = splitDiffFileLines(oldContents);
  const newLines = splitDiffFileLines(newContents);
  const hunksMatch = fileDiff.hunks.every(
    (hunk) =>
      hunkSideMatches(
        fileDiff.deletionLines,
        hunk.deletionLineIndex,
        oldLines,
        hunk.deletionStart,
        hunk.deletionCount,
      ) &&
      hunkSideMatches(
        fileDiff.additionLines,
        hunk.additionLineIndex,
        newLines,
        hunk.additionStart,
        hunk.additionCount,
      ),
  );
  return (
    hunksMatch &&
    oldLines.length - hunkSideEnd(lastHunk.deletionStart, lastHunk.deletionCount) ===
      newLines.length - hunkSideEnd(lastHunk.additionStart, lastHunk.additionCount)
  );
}

const CONTEXT_LINES_PER_PRESS = 100;

/**
 * How many of a gap's lines `presses` have opened: `after` the hunk above it and `before` the one
 * below. Between two hunks each press opens some on both sides; a lone hidden line always shows.
 */
export function openedDiffContext(input: {
  readonly count: number;
  readonly presses: number;
  readonly hasHunkAbove: boolean;
  readonly hasHunkBelow: boolean;
}): { readonly after: number; readonly before: number } {
  const opened =
    input.count === 1 ? 1 : Math.min(input.count, input.presses * CONTEXT_LINES_PER_PRESS);
  if (!input.hasHunkBelow) return { after: opened, before: 0 };
  const after = input.hasHunkAbove ? Math.ceil(opened / 2) : 0;
  return { after, before: opened - after };
}

/**
 * The unchanged lines a patch leaves out before hunk `index`, or after the last hunk when `index`
 * is the hunk count. `count` is null for that trailing gap until the new file's length is known.
 */
export function diffContextGap(
  hunks: DiffReviewFile["hunks"],
  index: number,
  newLineCount: number | null,
): { readonly oldStart: number; readonly newStart: number; readonly count: number | null } {
  // A side with no lines names the line before the hunk.
  const first = (start: number, count: number) => (count === 0 ? start + 1 : start);
  const previous = hunks[index - 1];
  const oldStart = previous
    ? first(previous.deletionStart, previous.deletionCount) + previous.deletionCount
    : 1;
  const newStart = previous
    ? first(previous.additionStart, previous.additionCount) + previous.additionCount
    : 1;
  const next = hunks[index];
  const count = next
    ? first(next.additionStart, next.additionCount) - newStart
    : newLineCount === null
      ? null
      : newLineCount - newStart + 1;
  return { oldStart, newStart, count: count === null ? null : Math.max(0, count) };
}
