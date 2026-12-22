import { parsePatchFiles } from "@pierre/diffs/utils/parsePatchFiles";
import { describe, expect, it } from "vite-plus/test";

import { diffContextGap } from "./diffContext.ts";
import { diffSearchMarks, findInDiffLines, findInDiffRows, pairSplitDiffRows } from "./diffRows.ts";

const CHANGES = { " ": "context", "-": "delete", "+": "add" } as const;
const row = (id: string) => ({ id, change: CHANGES[id[0] as keyof typeof CHANGES] });

describe("diff rows", () => {
  it.each([
    { rows: [" a", "-b", "+B", " c"], pairs: [" a| a", "-b|+B", " c| c"] },
    { rows: ["-a", "-b", "+A"], pairs: ["-a|+A", "-b|"] },
    { rows: ["-a", "+A", "+B", "+C"], pairs: ["-a|+A", "|+B", "|+C"] },
    // Additions that a deletion follows are two blocks.
    { rows: ["+A", "-b", "+B"], pairs: ["|+A", "-b|+B"] },
  ])("pairs $rows side by side", ({ rows, pairs }) => {
    expect(
      pairSplitDiffRows(rows.map(row)).map(
        ({ left, right }) => `${left?.id ?? ""}|${right?.id ?? ""}`,
      ),
    ).toEqual(pairs);
  });

  it("finds literal text whatever its case", () => {
    expect(findInDiffLines(["Call(a) call(A)", "calla"], "CALL(a)")).toEqual([
      { line: 0, start: 0, end: 7 },
      { line: 0, start: 8, end: 15 },
    ]);
  });

  it("marks every match in the lines and the current one", () => {
    const rows = [
      { id: "h", kind: "file", fileId: "f", content: "save" },
      { id: "a", kind: "line", fileId: "f", content: "save(save)" },
      { id: "b", kind: "line", fileId: "f", content: "Save" },
    ];
    expect(diffSearchMarks(findInDiffRows(rows, "save"), 1)).toEqual({
      rangesByRowId: {
        a: [
          { start: 0, end: 4 },
          { start: 5, end: 9 },
        ],
        b: [{ start: 0, end: 4 }],
      },
      currentRowId: "a",
      currentStart: 5,
    });
  });

  it("measures the unchanged lines around hunks that only add or only delete", () => {
    const [patch] = parsePatchFiles(
      "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -3,0 +4 @@\n+new\n@@ -9 +9,0 @@\n-old\n",
    );
    const hunks = patch!.files[0]!.hunks;
    expect([0, 1, 2].map((index) => diffContextGap(hunks, index, 12))).toEqual([
      { oldStart: 1, newStart: 1, count: 3 },
      { oldStart: 4, newStart: 5, count: 5 },
      { oldStart: 10, newStart: 10, count: 3 },
    ]);
    expect(diffContextGap(hunks, 2, null).count).toBeNull();
  });
});
