import { describe, expect, it } from "vite-plus/test";
import type { PullRequestReviewThread } from "@t3tools/contracts/pullRequest";
import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter";
import { buildReviewParsedDiff } from "../review/reviewModel";
import { pullRequestContextLines, withPullRequestDiffContext } from "./pullRequestDiffContext";
import { annotatePullRequestDiff, reviewLinesAnchor } from "./pullRequestDiffComments";
import { hidePullRequestWhitespace } from "./pullRequestDiffWhitespace";
const data: NativeReviewDiffData = {
  rows: [
    { kind: "file", id: "header", fileId: "f", filePath: "a.ts" },
    { kind: "line", id: "old", fileId: "f", change: "delete", oldLineNumber: 2 },
    { kind: "line", id: "new", fileId: "f", change: "add", newLineNumber: 2 },
  ],
  files: [{ id: "f", path: "a.ts", language: "typescript", additions: 1, deletions: 1 }],
  commentTargetsByRowId: new Map(),
  rowIdByCommentLineId: new Map(),
  additions: 1,
  deletions: 1,
};
const thread: PullRequestReviewThread = {
  id: "t",
  path: "a.ts",
  line: 2,
  side: "left",
  isResolved: false,
  isOutdated: false,
  comments: [],
};
describe("PR comments in continuous native diffs", () => {
  it("anchors old/new lines separately despite identical line numbers", () => {
    const annotated = annotatePullRequestDiff(
      data,
      [thread, { ...thread, id: "right", side: "right" }],
      [],
      "abc",
    );
    expect(annotated.rows.map((row) => row.id)).toEqual([
      "header",
      "old",
      "discussion:t",
      "new",
      "discussion:right",
    ]);
  });
  it("keeps outdated and unloaded anchors off the current code", () => {
    const annotated = annotatePullRequestDiff(
      data,
      [
        { ...thread, isOutdated: true },
        { ...thread, id: "missing", path: "b.ts" },
      ],
      [
        {
          id: "draft",
          path: "a.ts",
          position: { kind: "added", newLine: 2 },
          body: "Feedback",
          code: "",
          headSha: "old",
        },
      ],
      "new",
    );
    expect(annotated.rows).toEqual(data.rows);
  });
  it("supports file-level threads and current private drafts without changing code IDs", () => {
    const annotated = annotatePullRequestDiff(
      data,
      [{ ...thread, line: null }],
      [
        {
          id: "draft",
          path: "a.ts",
          position: { kind: "added", newLine: 2 },
          body: "Feedback",
          code: "",
          headSha: "abc",
        },
      ],
      "abc",
    );
    expect(annotated.rows.map((row) => row.id)).toEqual([
      "header",
      "discussion:t",
      "old",
      "new",
      "draft:draft",
    ]);
    expect(
      annotated.rows.filter((row) => row.kind === "comment").map((row) => row.filePath),
    ).toEqual(["a.ts", "a.ts"]);
    expect(annotated.commentTargetsByRowId).toBe(data.commentTargetsByRowId);
  });
  // A host refuses the whole review over one comment it cannot place.
  it("anchors comments to the host's diff with whitespace hidden and hidden lines opened", () => {
    const source = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`);
    const lines = source.map((line, index) =>
      index === 1 ? `  ${line}` : index === 10 ? `${line}!` : line,
    );
    const host = buildReviewParsedDiff(
      [
        "diff --git a/a.ts b/a.ts",
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -1,3 +1,3 @@",
        " line 1",
        "-line 2",
        "+  line 2",
        " line 3",
        "@@ -10,3 +10,3 @@",
        " line 10",
        "-line 11",
        "+line 11!",
        " line 12",
        "",
      ].join("\n"),
      "test",
    );
    const quiet = hidePullRequestWhitespace(host);
    if (host.kind !== "files" || quiet.kind !== "files") throw new Error("Expected files");
    const contents = pullRequestContextLines(quiet.files[0]!, {
      oldContents: source.join("\n"),
      newContents: lines.join("\n"),
    });
    const opened = withPullRequestDiffContext(
      quiet,
      new Map([
        [quiet.files[0]!.id, { presses: new Map([[1, 1]]), loadingGap: null, lines: contents }],
      ]),
    );
    if (opened.kind !== "files") throw new Error("Expected files");
    const rows = opened.files[0]!.rows.filter((row) => row.kind === "line");
    expect(rows.map((row) => [row.newLineNumber, row.content])).toEqual([
      ...lines.slice(0, 10).map((line, index) => [index + 1, line]),
      [null, "line 11"],
      [11, "line 11!"],
      [12, "line 12"],
    ]);
    const anchor = (from: number, to: number) =>
      reviewLinesAnchor([host.files[0], quiet.files[0]], rows.slice(from, to), true);
    expect(anchor(1, 2)).toEqual({ position: { kind: "added", newLine: 2 } });
    expect(anchor(5, 6)).toBeNull();
    expect(anchor(10, 13)).toEqual({
      startPosition: { kind: "deleted", oldLine: 11 },
      position: { kind: "context", oldLine: 12, newLine: 12, side: "right" },
    });
  });
});
