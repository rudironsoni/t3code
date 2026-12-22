import type { ReviewCommentContext } from "@t3tools/client-runtime/review-comment-context";
import { formatDiffExcerpt } from "@t3tools/shared/diffExcerpt";
import { inferReviewCommentFenceLanguage } from "@t3tools/shared/reviewCommentFormat";
import { useState } from "react";

import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter";
import {
  buildReviewCommentTarget,
  clearReviewCommentTarget,
  completeReviewCommentRange,
  formatReviewSelectedRangeLabel,
  getSelectedReviewCommentLines,
  nextReviewSheetId,
  reviewCommentSelectionScope,
  selectReviewCommentAnchor,
  setReviewCommentTarget,
  useReviewCommentSelection,
  type ReviewCommentTarget,
} from "../review/reviewCommentSelection";

/** Selected diff lines as the context an agent reads, with their excerpt. */
export function selectedLinesContext(target: ReviewCommentTarget): ReviewCommentContext {
  return {
    id: `${target.sectionId}:${target.filePath}:${target.startIndex}:${target.endIndex}`,
    sectionId: target.sectionId,
    sectionTitle: target.sectionTitle,
    filePath: target.filePath,
    startIndex: target.startIndex,
    endIndex: target.endIndex,
    rangeLabel: formatReviewSelectedRangeLabel(target),
    text: "",
    diff: formatDiffExcerpt(getSelectedReviewCommentLines(target)),
    fenceLanguage: inferReviewCommentFenceLanguage(target.filePath),
  };
}

/** What an agent is told the lines came from. */
type ReviewLinesSection = Pick<ReviewCommentTarget, "sectionId" | "sectionTitle">;

/**
 * Lines picked in a change request's diff: a long press starts a range and the next taps move its
 * end. It lives in the review selection store, so a sheet clears it once it has used the lines.
 */
export function usePullRequestLineSelection(input: {
  readonly section: ReviewLinesSection;
  /** The selection is dropped when this changes, as the lines may have moved. */
  readonly headSha: string | null;
  readonly data: Pick<NativeReviewDiffData, "commentTargetsByRowId" | "rowIdByCommentLineId">;
}) {
  const { data } = input;
  const [screenId] = useState(nextReviewSheetId);
  const { section } = input;
  const scope = reviewCommentSelectionScope(screenId, "pull-request", {
    id: section.sectionId,
    content: input.headSha,
  });
  const { target, pending } = useReviewCommentSelection(scope);
  const lines = target ? getSelectedReviewCommentLines(target) : [];
  const rowIds = lines.flatMap((line) => data.rowIdByCommentLineId.get(line.id) ?? []);
  const clear = () => {
    if (target || pending) clearReviewCommentTarget();
  };
  const anchorAt = (rowId: string | null) => {
    const line = rowId === null ? undefined : data.commentTargetsByRowId.get(rowId);
    return line && rowId !== null ? { ...section, ...line, rowId } : null;
  };
  return {
    target,
    lines,
    rowIds,
    /** Set while taps extend the selection instead of acting on a line. */
    ranging: pending !== null,
    clear,
    select: (rowId: string | null) => {
      const anchor = anchorAt(rowId);
      if (!scope || !anchor) return clear();
      setReviewCommentTarget(
        scope,
        buildReviewCommentTarget(anchor, anchor.lineIndex, anchor.lineIndex),
      );
    },
    startRange: (rowId: string | null) => {
      const anchor = anchorAt(rowId);
      if (!scope || !anchor) return clear();
      selectReviewCommentAnchor(
        scope,
        anchor,
        buildReviewCommentTarget(anchor, anchor.lineIndex, anchor.lineIndex),
      );
    },
    /** False when there is no range in the line's file to extend. */
    extendTo: (rowId: string | null) => {
      const anchor = anchorAt(rowId);
      // Opened lines may have moved the start since it was picked; its line keeps its id.
      const startLine = pending?.lines[pending.lineIndex];
      const start = anchorAt((startLine && data.rowIdByCommentLineId.get(startLine.id)) ?? null);
      if (!scope || !anchor || !start || start.filePath !== anchor.filePath) return false;
      completeReviewCommentRange(
        scope,
        buildReviewCommentTarget(start, start.lineIndex, anchor.lineIndex),
      );
      return true;
    },
  };
}
