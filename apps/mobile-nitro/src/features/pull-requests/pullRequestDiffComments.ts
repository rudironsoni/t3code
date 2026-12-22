import type { SelectedLineRange } from "@pierre/diffs";
import type { DiffReviewFile } from "@t3tools/client-runtime/diff-review-comment";
import { pullRequestCommentPreview } from "@t3tools/client-runtime/pull-request-markdown";
import type { PendingReviewComment } from "@t3tools/client-runtime/pull-request-review-drafts";
import type { DiffRow } from "@t3tools/client-runtime/review-guide-tour";
import type {
  PullRequestDiffSide,
  PullRequestReviewPosition,
  PullRequestReviewThread,
} from "@t3tools/contracts/pullRequest";
import { msg, plural, part } from "gt-i18n";

import type { MessageResolver } from "../../i18n/messages.ts";
import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter.ts";
import type { NativeReviewDiffRow } from "../review/nativeReviewDiffTypes.ts";
import type { ReviewRenderableFile } from "../review/reviewModel.ts";

// apps/mobile's pullRequestDiffComments.ts.

type NumberedLine = Pick<NativeReviewDiffRow, "change" | "oldLineNumber" | "newLineNumber">;

/** A review guide's excerpt line, numbered like the diff's. */
export function guideLine(row: DiffRow): NumberedLine {
  return {
    change: row.kind === "deletion" ? "delete" : row.kind === "addition" ? "add" : "context",
    oldLineNumber: row.oldLine,
    newLineNumber: row.newLine,
  };
}

/** Whether a draft comment sits under this line, the last one it covers. */
export function isDraftOnLine(draft: PendingReviewComment, line: NumberedLine): boolean {
  return (
    reviewLine(draft.position) ===
    (oldSide(draft.position) ? line.oldLineNumber : line.newLineNumber)
  );
}

/** The lines from `first` to `last` as the shared comment anchors take them. */
export function diffLineRange(first: NumberedLine, last: NumberedLine): SelectedLineRange | null {
  const point = (line: NumberedLine) =>
    line.change === "delete"
      ? { line: line.oldLineNumber, side: "deletions" as const }
      : { line: line.newLineNumber, side: "additions" as const };
  const start = point(first);
  const end = point(last);
  return start.line == null || end.line == null
    ? null
    : { start: start.line, side: start.side, end: end.line, endSide: end.side };
}

/** A shown file as the shared comment anchors and context lookups read it. */
export function diffReviewFile(file: ReviewRenderableFile): DiffReviewFile {
  return {
    hunks: file.hunks ?? [],
    additionLines: file.additionLines,
    deletionLines: file.deletionLines,
    isPartial: true,
  };
}

function oldSide(position: PullRequestReviewPosition) {
  return position.kind === "deleted" || (position.kind === "context" && position.side === "left");
}

function draftSide(position: PullRequestReviewPosition): PullRequestDiffSide {
  return oldSide(position) ? "left" : "right";
}

function reviewLine(position: PullRequestReviewPosition) {
  if (position.kind === "deleted" || (position.kind === "context" && position.side === "left"))
    return position.oldLine;
  return position.newLine;
}

export function reviewPositionLabel(
  draft: Pick<PendingReviewComment, "position" | "startPosition">,
  resolve: MessageResolver,
) {
  const { position, startPosition } = draft;
  const label = (at: PullRequestReviewPosition) =>
    oldSide(at)
      ? resolve(msg`Old line ${{ line: reviewLine(at) }}`)
      : resolve(msg`Line ${{ line: reviewLine(at) }}`);
  if (startPosition === undefined) return label(position);
  return oldSide(startPosition) || oldSide(position)
    ? `${label(startPosition)} – ${label(position)}`
    : resolve(
        msg`Lines ${{ start: reviewLine(startPosition) }} to ${{ end: reviewLine(position) }}`,
      );
}

/** Puts the review threads and this head's draft comments under the lines they are on. */
export function annotatePullRequestDiff(
  data: NativeReviewDiffData,
  threads: readonly PullRequestReviewThread[],
  drafts: readonly PendingReviewComment[],
  headSha: string | undefined,
  resolve: MessageResolver,
): NativeReviewDiffData {
  if (threads.length === 0 && drafts.length === 0) return data;
  const liveThreads = threads.filter((thread) => !thread.isOutdated);
  const currentDrafts = drafts.filter((draft) => draft.headSha === headSha);
  const wanted = new Map<string, Record<PullRequestDiffSide, Set<number>>>();
  const want = (path: string, side: PullRequestDiffSide, line: number | null) => {
    let sides = wanted.get(path);
    if (!sides) {
      sides = { left: new Set(), right: new Set() };
      wanted.set(path, sides);
    }
    if (line !== null) sides[side].add(line);
  };
  for (const thread of liveThreads) want(thread.path, thread.side, thread.line);
  for (const draft of currentDrafts) {
    want(draft.path, draftSide(draft.position), reviewLine(draft.position));
  }
  if (wanted.size === 0) return data;
  const anchors = new Map<string, NativeReviewDiffRow[]>();
  const firstByPath = new Map<string, NativeReviewDiffRow>();
  const lines = new Map<string, NativeReviewDiffRow>();
  const lineKey = (path: string, side: PullRequestDiffSide, line: number) =>
    `${side}:${line}:${path}`;
  const paths = new Map(data.files.map((file) => [file.id, file.path]));
  for (const row of data.rows) {
    const filePath = row.filePath ?? (row.fileId ? paths.get(row.fileId) : undefined);
    const sides = filePath ? wanted.get(filePath) : undefined;
    if (!filePath || !sides) continue;
    if (row.kind === "file") firstByPath.set(filePath, row);
    if (row.kind !== "line") continue;
    if (row.oldLineNumber && sides.left.has(row.oldLineNumber))
      lines.set(lineKey(filePath, "left", row.oldLineNumber), row);
    if (row.newLineNumber && sides.right.has(row.newLineNumber))
      lines.set(lineKey(filePath, "right", row.newLineNumber), row);
  }
  const attach = (
    anchor: NativeReviewDiffRow | undefined,
    filePath: string,
    id: string,
    title: string,
    body: string,
    label: string,
  ) => {
    if (!anchor) return;
    const rows = anchors.get(anchor.id) ?? [];
    rows.push({
      kind: "comment",
      id,
      ...(anchor.fileId ? { fileId: anchor.fileId } : {}),
      filePath,
      commentTitle: title,
      commentText: body,
      commentRangeLabel: label,
    });
    anchors.set(anchor.id, rows);
  };
  for (const thread of liveThreads) {
    const anchor =
      thread.line === null
        ? firstByPath.get(thread.path)
        : lines.get(lineKey(thread.path, thread.side, thread.line));
    const first = thread.comments[0];
    const count = thread.commentCount ?? thread.comments.length;
    attach(
      anchor,
      thread.path,
      `discussion:${thread.id}`,
      [
        first?.author?.login ?? resolve(msg("Discussion")),
        ...(thread.isResolved ? [resolve(msg({ context: "review thread state" })`Resolved`)] : []),
        ...(count > 1
          ? [
              resolve(
                msg`${plural(
                  { count },
                  { one: part`${{ count }} comment`, other: part`${{ count }} comments` },
                )}`,
              ),
            ]
          : []),
      ].join(" · "),
      pullRequestCommentPreview(first?.body ?? ""),
      thread.line === null ? "file" : String(thread.line),
    );
  }
  for (const draft of currentDrafts) {
    const line = reviewLine(draft.position);
    attach(
      lines.get(lineKey(draft.path, draftSide(draft.position), line)),
      draft.path,
      `draft:${draft.id}`,
      resolve(msg("Pending review · Tap to edit")),
      pullRequestCommentPreview(draft.body),
      draft.startPosition ? `${reviewLine(draft.startPosition)}–${line}` : String(line),
    );
  }
  if (anchors.size === 0) return data;
  const rows: NativeReviewDiffRow[] = [];
  for (const row of data.rows) {
    rows.push(row);
    const comments = anchors.get(row.id);
    if (comments) rows.push(...comments);
  }
  return { ...data, rows };
}
