import { pairSplitDiffRows } from "@t3tools/client-runtime/diff-rows";

import type { NativeReviewDiffRow } from "../diffs/nativeReviewDiffSurface";
import type { NativeReviewVisibleRange } from "./reviewDiffHighlightScheduler";

interface SplitDiffRows {
  readonly rows: ReadonlyArray<NativeReviewDiffRow>;
  /** The unified rows a range of split rows covers. */
  readonly unifiedRange: (range: NativeReviewVisibleRange) => NativeReviewVisibleRange;
}

interface SplitRow {
  readonly row: NativeReviewDiffRow;
  readonly first: number;
  readonly last: number;
}

type LineEntry = {
  readonly change: "context" | "add" | "delete";
  readonly row: NativeReviewDiffRow;
  readonly index: number;
  readonly comments: SplitRow[];
};

/** Two columns of code. Comments span both, under the pair that holds their line. */
export function splitDiffRows(unified: ReadonlyArray<NativeReviewDiffRow>): SplitDiffRows {
  const split: SplitRow[] = [];
  let lines: LineEntry[] = [];
  const flush = () => {
    for (const { left, right } of pairSplitDiffRows(lines)) {
      const sides = left === right ? [left] : [left, right];
      const entries = sides.filter((side) => side !== null);
      const indices = entries.map((entry) => entry.index);
      split.push({
        row: {
          kind: "split",
          id: `split:${entries[0]!.row.id}`,
          fileId: entries[0]!.row.fileId,
          sides: sides.map((side) => side?.row ?? null),
        },
        first: Math.min(...indices),
        last: Math.max(...indices),
      });
      for (const entry of entries) split.push(...entry.comments);
    }
    lines = [];
  };
  unified.forEach((row, index) => {
    if (row.kind === "line") {
      lines.push({ change: row.change ?? "context", row, index, comments: [] });
      return;
    }
    const passed = { row, first: index, last: index };
    const line = lines.at(-1);
    if (row.kind === "comment" && line) {
      line.comments.push(passed);
      return;
    }
    flush();
    split.push(passed);
  });
  flush();

  // Pairing moves additions up beside deletions, so a range's ends aren't always its extremes.
  const firsts = split.map((entry) => entry.first);
  for (let index = firsts.length - 2; index >= 0; index -= 1)
    firsts[index] = Math.min(firsts[index]!, firsts[index + 1]!);
  const lasts = split.map((entry) => entry.last);
  for (let index = 1; index < lasts.length; index += 1)
    lasts[index] = Math.max(lasts[index]!, lasts[index - 1]!);
  return {
    rows: split.map((entry) => entry.row),
    unifiedRange: ({ firstRowIndex, lastRowIndex }) => ({
      firstRowIndex: firsts[firstRowIndex] ?? 0,
      lastRowIndex: lasts[Math.min(lastRowIndex, lasts.length - 1)] ?? 0,
    }),
  };
}
