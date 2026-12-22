import type {
  PullRequestDiffSide,
  PullRequestReviewPosition,
  PullRequestReviewThread,
} from "@t3tools/contracts/pullRequest";
import { mSource, msg, plural, part } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";
import type { NativeReviewDiffRow } from "../diffs/nativeReviewDiffSurface";
import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter";
import type { ReviewRenderableFile, ReviewRenderableLineRow } from "../review/reviewModel";
import { resolveDiffReviewAnchor } from "@t3tools/client-runtime/diff-review-comment";
import { pullRequestCommentPreview } from "@t3tools/client-runtime/pull-request-markdown";
import type { PendingReviewComment } from "@t3tools/client-runtime/pull-request-review-drafts";

const selectionPoint = (line: ReviewRenderableLineRow) =>
  line.change === "delete"
    ? { line: line.oldLineNumber, side: "deletions" as const }
    : { line: line.newLineNumber, side: "additions" as const };

/**
 * Where a comment on these lines goes, or null when the host would refuse it. The first file that
 * holds the lines decides, so pass the one the host sent before one with whitespace hidden.
 */
export function reviewLinesAnchor(
  files: ReadonlyArray<
    Pick<ReviewRenderableFile, "hunks" | "additionLines" | "deletionLines"> | undefined
  >,
  lines: ReadonlyArray<ReviewRenderableLineRow>,
  ranged: boolean,
): Pick<PendingReviewComment, "position" | "startPosition"> | null {
  const first = lines[0] && selectionPoint(lines[0]);
  const last = first && selectionPoint(lines.at(-1)!);
  if (!first?.line || !last?.line || (lines.length > 1 && !ranged)) return null;
  const range = { start: first.line, side: first.side, end: last.line, endSide: last.side };
  for (const file of files) {
    if (!file?.hunks) continue;
    const anchor = resolveDiffReviewAnchor(
      { ...file, hunks: file.hunks, isPartial: true },
      range,
      ranged,
    );
    if (anchor) return anchor;
  }
  return null;
}
export function discussionCommentCountLabel(count: number, resolve: MessageResolver = mSource) {
  return resolve(
    msg`${plural(
      { count },
      {
        one: part`${{ count }} comment`,
        other: part`${{ count }} comments`,
      },
    )}`,
  );
}
function reviewPositionLabel(
  position: PullRequestReviewPosition,
  resolve: MessageResolver = mSource,
) {
  const oldSide =
    position.kind === "deleted" || (position.kind === "context" && position.side === "left");
  const line = reviewLine(position);
  return oldSide ? resolve(msg`Old line ${{ line }}`) : resolve(msg`Line ${{ line }}`);
}
/** The lines a review comment covers, such as "Lines 4–9". */
export function reviewCommentLinesLabel(
  comment: Pick<PendingReviewComment, "position" | "startPosition">,
  resolve: MessageResolver = mSource,
) {
  const { position, startPosition } = comment;
  if (!startPosition) return reviewPositionLabel(position, resolve);
  if (draftSide(startPosition) !== draftSide(position))
    return `${reviewPositionLabel(startPosition, resolve)} – ${reviewPositionLabel(position, resolve)}`;
  const start = reviewLine(startPosition);
  const end = reviewLine(position);
  return draftSide(position) === "left"
    ? resolve(msg`Old lines ${{ start }}–${{ end }}`)
    : resolve(msg`Lines ${{ start }}–${{ end }}`);
}
function draftSide(position: PullRequestReviewPosition): PullRequestDiffSide {
  return position.kind === "deleted" || (position.kind === "context" && position.side === "left")
    ? "left"
    : "right";
}

function reviewLine(position: PullRequestReviewPosition) {
  if (position.kind === "deleted" || (position.kind === "context" && position.side === "left"))
    return position.oldLine;
  return position.newLine;
}
export function annotatePullRequestDiff(
  data: NativeReviewDiffData,
  threads: readonly PullRequestReviewThread[],
  drafts: readonly PendingReviewComment[],
  headSha: string | undefined,
  resolve: MessageResolver = mSource,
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
      fileId: anchor.fileId,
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
