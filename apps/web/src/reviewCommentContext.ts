import type { TextDocument } from "@pierre/diffs/edit";
import { PullRequestContextMetadata } from "@t3tools/contracts/composerContext";
import * as Schema from "effect/Schema";
import { quoteGitPatchPath } from "@t3tools/shared/gitPatchPath";
import {
  FILE_COMMENT_SECTION_TITLE,
  inferReviewCommentFenceLanguage,
  isFileReviewSectionId,
  resolveReviewCommentSectionTitle,
} from "@t3tools/shared/reviewCommentFormat";

import type { ReviewCommentContext } from "@t3tools/client-runtime/review-comment-context";

export {
  buildDiffReviewComment,
  diffReviewSelectionId,
  diffSelectionBottom,
  relocateDiffReviewComment,
  resolveDiffReviewAnchor,
  resolveDiffReviewPosition,
  restoreDiffReviewCommentRange,
} from "@t3tools/client-runtime/diff-review-comment";

const ReviewCommentSelectionSchema = Schema.Struct({
  start: Schema.Number,
  side: Schema.Literals(["additions", "deletions"]),
  end: Schema.Number,
  endSide: Schema.Literals(["additions", "deletions"]),
});
export const ReviewCommentContextSchema = Schema.Struct({
  id: Schema.String,
  sectionId: Schema.String,
  sectionTitle: Schema.String,
  filePath: Schema.String,
  startIndex: Schema.Number,
  endIndex: Schema.Number,
  rangeLabel: Schema.String,
  text: Schema.String,
  diff: Schema.String,
  fenceLanguage: Schema.optional(Schema.String),
  selection: Schema.optional(ReviewCommentSelectionSchema),
  pullRequest: Schema.optional(PullRequestContextMetadata),
});

export function formatReviewCommentFence(language: string, contents: string): string {
  const longestBacktickRun = Math.max(
    0,
    ...Array.from(contents.matchAll(/`+/g), (match) => match[0].length),
  );
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return [`${fence}${language}`, contents.trimEnd(), fence].join("\n");
}

export type { ReviewCommentContext };

/** Lines break where the editor breaks them: at `\n`, `\r\n` and a lone `\r`. */
export function fileLineRange(contents: string, startLine: number, endLine: number): string[] {
  return contents.split(/\r\n|\r|\n/, Math.min(endLine, 0xffffffff)).slice(startLine - 1);
}

/** Whether the lines a file comment points at still hold the code it quotes. */
export function fileReviewCommentMatches(comment: ReviewCommentContext, contents: string): boolean {
  const lines = fileLineRange(contents, comment.startIndex + 1, comment.endIndex + 1);
  return (
    lines.length === comment.endIndex - comment.startIndex + 1 && lines.join("\n") === comment.diff
  );
}

type FileCommentDocument = Pick<
  TextDocument,
  "lineCount" | "offsetAt" | "getLineLength" | "getTextSlice"
>;

/** Rebuilding comments on every edit can use the editor's line index and LF-normalized text. */
function fileCommentDiff(
  contents: string | FileCommentDocument,
  startLine: number,
  endLine: number,
) {
  if (typeof contents === "string") return fileLineRange(contents, startLine, endLine).join("\n");
  if (startLine > contents.lineCount) return "";
  const last = Math.min(endLine, contents.lineCount) - 1;
  const quote = contents.getTextSlice(
    contents.offsetAt({ line: startLine - 1, character: 0 }),
    contents.offsetAt({ line: last, character: contents.getLineLength(last) }),
  );
  // Draft comments can outlive the editor. Detach slices that would keep its file buffer alive.
  return ` ${quote}`.slice(1);
}

export function buildFileReviewComment(input: {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  text: string;
  contents: string | FileCommentDocument;
}): ReviewCommentContext {
  const startLine = Math.max(1, Math.min(input.startLine, input.endLine));
  const endLine = Math.max(startLine, Math.max(input.startLine, input.endLine));
  const trimmedText = input.text.trim();
  const sectionId = `file:${input.filePath}`;
  return {
    id: input.id,
    sectionId,
    sectionTitle: resolveReviewCommentSectionTitle({
      sectionId,
      sectionTitle: FILE_COMMENT_SECTION_TITLE,
      text: trimmedText,
    }),
    filePath: input.filePath,
    startIndex: startLine - 1,
    endIndex: endLine - 1,
    // oxlint-disable-next-line t3code/no-untranslated-copy -- stored in the review comment record sent to the agent
    rangeLabel: startLine === endLine ? `L${startLine}` : `L${startLine} to L${endLine}`,
    text: trimmedText,
    diff: fileCommentDiff(input.contents, startLine, endLine),
    fenceLanguage: inferReviewCommentFenceLanguage(input.filePath),
  };
}

export function buildReviewCommentRenderablePatch(comment: ReviewCommentContext): string {
  // A Files panel comment quotes file lines, not hunks, even when the file is a `.diff`.
  if ((comment.fenceLanguage ?? "diff") !== "diff" || isFileReviewSectionId(comment.sectionId)) {
    return "";
  }
  if (comment.diff.trim().length === 0) {
    return "";
  }
  const diff = comment.diff.trimStart().replace(/\n+$/, "");
  if (diff.startsWith("diff --git ")) {
    return diff;
  }

  const normalizedPath = comment.filePath.replaceAll("\\", "/");
  const oldPath = quoteGitPatchPath(`a/${normalizedPath}`);
  const newPath = quoteGitPatchPath(`b/${normalizedPath}`);
  return [`diff --git ${oldPath} ${newPath}`, `--- ${oldPath}`, `+++ ${newPath}`, diff].join("\n");
}
