import {
  COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS,
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
  type ComposerContextId,
  type PullRequestContextMetadata,
  type ReviewCommentContextRecord,
} from "@t3tools/contracts/composerContext";
import {
  sanitizeComposerContextLabel,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import {
  clampReviewCommentFenceLanguage,
  clampReviewCommentSectionId,
  clampReviewCommentShortString,
  clampReviewCommentText,
} from "@t3tools/shared/reviewCommentFormat";
import { type M, msg } from "gt-i18n";

interface ReviewCommentSelection {
  readonly start: number;
  readonly side: "additions" | "deletions";
  readonly end: number;
  readonly endSide: "additions" | "deletions";
}

export interface ReviewCommentContext {
  readonly id: string;
  readonly sectionId: string;
  readonly sectionTitle: string;
  readonly filePath: string;
  readonly startIndex: number;
  readonly endIndex: number;
  readonly rangeLabel: string;
  readonly text: string;
  readonly diff: string;
  readonly fenceLanguage?: string | undefined;
  readonly selection?: ReviewCommentSelection | undefined;
  readonly pullRequest?: PullRequestContextMetadata | undefined;
}

export type ReviewCommentPresentation = ReviewCommentContext | ReviewCommentContextRecord;

function basename(filePath: string): string {
  return filePath.split(/[\\/]/).at(-1) ?? filePath;
}

function diffRangeLabel(
  start: string,
  end: string | undefined,
  before: boolean,
  resolve: M | undefined,
): string {
  if (resolve === undefined) {
    return `L${start}${end ? ` to L${end}` : ""}${before ? " (before)" : ""}`;
  }
  if (end === undefined) {
    return before
      ? resolve(msg({ context: "line in the old version of a diff" })`L${{ start }} (before)`)
      : `L${start}`;
  }
  return before
    ? resolve(
        msg({
          context: "line range in the old version of a diff",
        })`L${{ start }} to L${{ end }} (before)`,
      )
    : resolve(msg({ context: "line range in a diff" })`L${{ start }} to L${{ end }}`);
}

/** Without `resolve` the label stays English, for records sent to the agent. */
export function reviewCommentContextLabel(comment: ReviewCommentPresentation, resolve?: M): string {
  const pullRequestNumber = pullRequestContextNumber(comment);
  if (isPullRequestSummaryContext(comment) && pullRequestNumber !== null) {
    return `#${pullRequestNumber}`;
  }
  const diffRange = /^([+-]?)(\d+)(?: to \1(\d+))?$/u.exec(comment.rangeLabel);
  const rangeLabel = diffRange
    ? diffRangeLabel(diffRange[2]!, diffRange[3], diffRange[1] === "-", resolve)
    : comment.rangeLabel;
  const sectionPullRequest = /^pull-request:(\d+)$/u.exec(comment.sectionId)?.[1];
  const prefix = sectionPullRequest === undefined ? "" : `#${sectionPullRequest} `;
  return `${prefix}${basename(comment.filePath)} ${rangeLabel}`;
}

export function isPullRequestSummaryContext(comment: ReviewCommentPresentation): boolean {
  if (comment.pullRequest !== undefined) return true;
  return (
    comment.sectionId.startsWith("pull-request:") &&
    comment.diff.trim().length === 0 &&
    /^PR #\d+$/u.test(comment.filePath)
  );
}

function pullRequestContextNumber(comment: ReviewCommentPresentation): number | null {
  if (comment.pullRequest !== undefined) return comment.pullRequest.number;
  const legacyNumber = /^PR #(\d+)$/u.exec(comment.filePath)?.[1];
  return legacyNumber === undefined ? null : Number(legacyNumber);
}

export function reviewCommentContextId(commentId: string): ComposerContextId {
  return toKindScopedComposerContextId("review-comment", commentId);
}

export function reviewCommentContextRecord(
  comment: ReviewCommentContext,
): ReviewCommentContextRecord {
  return {
    version: 1,
    contextId: reviewCommentContextId(comment.id),
    kind: "review-comment",
    label: sanitizeComposerContextLabel(reviewCommentContextLabel(comment), "review-comment"),
    sectionId: clampReviewCommentSectionId(comment.sectionId),
    sectionTitle: clampReviewCommentShortString(comment.sectionTitle),
    filePath: clampReviewCommentShortString(comment.filePath),
    startIndex: comment.startIndex,
    endIndex: comment.endIndex,
    rangeLabel: clampReviewCommentShortString(comment.rangeLabel),
    text: clampReviewCommentText(comment.text, COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS),
    diff: clampReviewCommentText(comment.diff, COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS),
    ...(comment.fenceLanguage !== undefined
      ? { fenceLanguage: clampReviewCommentFenceLanguage(comment.fenceLanguage) }
      : {}),
    ...(comment.pullRequest !== undefined ? { pullRequest: comment.pullRequest } : {}),
  };
}
