import {
  diffContextGap,
  openedDiffContext,
  reproducesPatch,
} from "@t3tools/client-runtime/diff-context";
import { cutLineNoteStart } from "@t3tools/shared/diffCutLines";

import type { NativeReviewDiffSource } from "../diffs/nativeReviewDiffTypes";
import type {
  ReviewParsedDiff,
  ReviewRenderableFile,
  ReviewRenderableHunkRow,
  ReviewRenderableRow,
} from "../review/reviewModel";

/** What the reader opened in one file, by the gap's place: before hunk N, or after the last one. */
export interface OpenedFileContext {
  readonly presses: ReadonlyMap<number, number>;
  readonly loadingGap: number | null;
  /** The new file's lines, once a press has loaded them. */
  readonly lines: ReadonlyArray<string> | null;
}

export const UNOPENED_FILE_CONTEXT: OpenedFileContext = {
  presses: new Map(),
  loadingGap: null,
  lines: null,
};

const cutFiles = new WeakMap<ReviewRenderableFile, boolean>();

/** The host shortened a line of this file, so its patch no longer matches the file's contents. */
function fileHasCutLines(file: ReviewRenderableFile): boolean {
  let cut = cutFiles.get(file);
  if (cut === undefined) {
    cut = [...file.additionLines, ...file.deletionLines].some(
      (line) => cutLineNoteStart(line.replace(/\n$/, "")) !== null,
    );
    cutFiles.set(file, cut);
  }
  return cut;
}

/** The new file's lines, or null when they no longer belong to this patch. */
export function pullRequestContextLines(
  file: ReviewRenderableFile,
  source: NativeReviewDiffSource,
): ReadonlyArray<string> | null {
  if (
    !file.hunks ||
    !reproducesPatch(
      { ...file, hunks: file.hunks, isPartial: true },
      source.oldContents,
      source.newContents,
    )
  )
    return null;
  const lines = source.newContents.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

// Git prints three unchanged lines after the last change, fewer only at the end of the file.
const GIT_CONTEXT_LINES = 3;

function withContextRows(
  file: ReviewRenderableFile,
  hunks: NonNullable<ReviewRenderableFile["hunks"]>,
  context: OpenedFileContext,
): ReviewRenderableFile {
  const { lines } = context;
  const rows: ReviewRenderableRow[] = [];
  const openGap = (index: number, hunkRow: ReviewRenderableHunkRow) => {
    const gap = diffContextGap(hunks, index, lines?.length ?? null);
    const last = hunks.at(-1)?.hunkContent.at(-1);
    const mayContinue = last?.type === "context" && last.lines >= GIT_CONTEXT_LINES;
    if (gap.count === 0 || (gap.count === null && !mayContinue)) {
      if (index < hunks.length) rows.push(hunkRow);
      return;
    }
    const opened =
      lines && gap.count !== null
        ? openedDiffContext({
            count: gap.count,
            presses: context.presses.get(index) ?? 0,
            hasHunkAbove: index > 0,
            hasHunkBelow: index < hunks.length,
          })
        : { after: 0, before: 0 };
    const pushLines = (from: number, to: number) => {
      for (let offset = from; offset < to; offset += 1) {
        const oldLineNumber = gap.oldStart + offset;
        const newLineNumber = gap.newStart + offset;
        rows.push({
          kind: "line",
          id: `${file.id}:context:${newLineNumber}`,
          change: "context",
          oldLineNumber,
          newLineNumber,
          oldPosition: oldLineNumber,
          newPosition: newLineNumber,
          content: lines?.[newLineNumber - 1] ?? "",
          additionTokenIndex: null,
          deletionTokenIndex: null,
          comparison: null,
        });
      }
    };
    pushLines(0, opened.after);
    const hidden = gap.count === null ? null : gap.count - opened.after - opened.before;
    if (hidden !== 0)
      rows.push({
        ...hunkRow,
        gap: { index, hiddenLines: hidden, loading: context.loadingGap === index },
      });
    if (gap.count !== null) pushLines(gap.count - opened.before, gap.count);
  };
  let hunkIndex = 0;
  for (const row of file.rows) {
    if (row.kind === "hunk") openGap(hunkIndex++, row);
    else rows.push(row);
  }
  openGap(hunks.length, {
    kind: "hunk",
    id: `${file.id}:hunk:${hunks.length}`,
    header: "",
    context: null,
  });
  return { ...file, rows };
}

const expandedFiles = new WeakMap<
  ReviewRenderableFile,
  { readonly context: OpenedFileContext; readonly file: ReviewRenderableFile }
>();

/** The diff with a row for every run of lines its patch leaves out, and the lines opened so far. */
export function withPullRequestDiffContext(
  parsed: ReviewParsedDiff,
  opened: ReadonlyMap<string, OpenedFileContext>,
): ReviewParsedDiff {
  if (parsed.kind !== "files") return parsed;
  return {
    ...parsed,
    files: parsed.files.map((file) => {
      if (
        !file.hunks?.length ||
        file.notice ||
        file.changeType === "new" ||
        file.changeType === "deleted" ||
        fileHasCutLines(file)
      )
        return file;
      const context = opened.get(file.id) ?? UNOPENED_FILE_CONTEXT;
      const known = expandedFiles.get(file);
      if (known?.context === context) return known.file;
      const expanded = withContextRows(file, file.hunks, context);
      expandedFiles.set(file, { context, file: expanded });
      return expanded;
    }),
  };
}
