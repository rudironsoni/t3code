import type { FileDiffMetadata } from "@pierre/diffs/types";
import { diffTextsWithPatch, hideWhitespaceChanges } from "@t3tools/client-runtime/diff-whitespace";
import { cutLineNoteStart } from "@t3tools/shared/diffCutLines";
import { createTwoFilesPatch } from "diff";

import {
  buildRenderableRows,
  type ReviewParsedDiff,
  type ReviewRenderableFile,
} from "../review/reviewModel";

const diffTexts = diffTextsWithPatch(createTwoFilesPatch);
const cutFiles = new WeakMap<ReviewRenderableFile, boolean>();

/** The host shortened a line of this file, so its patch no longer matches the file's contents. */
export function fileHasCutLines(file: ReviewRenderableFile): boolean {
  let cut = cutFiles.get(file);
  if (cut === undefined) {
    cut = [...file.additionLines, ...file.deletionLines].some(
      (line) => cutLineNoteStart(line.replace(/\n$/, "")) !== null,
    );
    cutFiles.set(file, cut);
  }
  return cut;
}

// Keeps a loaded file's rows when the next page arrives.
const quietFiles = new WeakMap<ReviewRenderableFile, ReviewRenderableFile>();

function withoutWhitespaceChanges(file: ReviewRenderableFile): ReviewRenderableFile {
  if (!file.hunks?.length || fileHasCutLines(file)) return file;
  const known = quietFiles.get(file);
  if (known) return known;
  const source: FileDiffMetadata = {
    name: file.path,
    type: file.changeType,
    hunks: file.hunks,
    additionLines: [...file.additionLines],
    deletionLines: [...file.deletionLines],
    splitLineCount: 0,
    unifiedLineCount: 0,
    additionCharacterCount: 0,
    deletionCharacterCount: 0,
    isPartial: true,
  };
  const { hunks } = hideWhitespaceChanges(source, diffTexts);
  // The header keeps the host's counts, as desktop does.
  const quiet = { ...file, hunks, rows: buildRenderableRows({ ...source, hunks }, file.id) };
  quietFiles.set(file, quiet);
  return quiet;
}

export function hidePullRequestWhitespace(parsed: ReviewParsedDiff): ReviewParsedDiff {
  return parsed.kind === "files"
    ? { ...parsed, files: parsed.files.map(withoutWhitespaceChanges) }
    : parsed;
}
