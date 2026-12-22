import { useAtomValue } from "@effect/atom-react";
import {
  diffContextGap,
  openedDiffContext,
  reproducesPatch,
} from "@t3tools/client-runtime/diff-context";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { msg } from "gt-i18n";
import { useEffect, useMemo, useRef, useState } from "react";

import { m as mNow } from "../../i18n/messages.ts";
import { commandError, pullRequests } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { alert } from "../../ui/uikit.ts";
import type {
  ReviewParsedDiff,
  ReviewRenderableFile,
  ReviewRenderableRow,
} from "../review/reviewModel.ts";
import { type PullRequestDiffParams, pullRequestTarget } from "./pullRequestDiff.ts";
import { diffReviewFile } from "./pullRequestDiffComments.ts";

/** What the reader opened in one file. A gap is named by the hunk below it. */
interface OpenedFile {
  readonly presses: ReadonlyMap<number, number>;
  readonly loadingGap: number | null;
  /** The new file's lines, once a press has loaded them. */
  readonly lines: ReadonlyArray<string> | null;
}

const UNOPENED: OpenedFile = { presses: new Map(), loadingGap: null, lines: null };
const NO_FILES: ReadonlyMap<string, OpenedFile> = new Map();
// Git prints three unchanged lines after the last change, fewer only at the end of the file.
const GIT_CONTEXT_LINES = 3;

function gapRowId(fileId: string, gap: number) {
  return `${fileId}:gap:${gap}`;
}

function rowsWithContext(
  file: ReviewRenderableFile,
  hunks: NonNullable<ReviewRenderableFile["hunks"]>,
  { lines, loadingGap, presses }: OpenedFile,
): ReadonlyArray<ReviewRenderableRow> {
  const rows: ReviewRenderableRow[] = [];
  /** Adds the lines around gap `index`; true when they run into the hunk below it. */
  const addGap = (index: number): boolean => {
    const gap = diffContextGap(hunks, index, lines?.length ?? null);
    const { count } = gap;
    if (count === 0) return false;
    if (count === null) {
      const last = hunks.at(-1)?.hunkContent.at(-1);
      if (last?.type !== "context" || last.lines < GIT_CONTEXT_LINES) return false;
    }
    const opened =
      lines === null || count === null
        ? { after: 0, before: 0 }
        : openedDiffContext({
            count,
            presses: presses.get(index) ?? 0,
            hasHunkAbove: index > 0,
            hasHunkBelow: index < hunks.length,
          });
    const addLines = (from: number, to: number) => {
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
          content: lines?.[newLineNumber - 1]?.replace(/\r$/, "") ?? "",
          additionTokenIndex: null,
          deletionTokenIndex: null,
          comparison: null,
        });
      }
    };
    addLines(0, opened.after);
    const hiddenLines = count === null ? null : count - opened.after - opened.before;
    if (hiddenLines !== 0)
      rows.push({
        kind: "hunk",
        id: gapRowId(file.id, index),
        header: "",
        context: null,
        gap: { hiddenLines, loading: loadingGap === index },
      });
    if (count !== null) addLines(count - opened.before, count);
    return opened.before > 0 || hiddenLines === 0;
  };
  let hunkIndex = 0;
  for (const row of file.rows) {
    if (row.kind === "hunk" && addGap(hunkIndex++)) continue;
    rows.push(row);
  }
  addGap(hunks.length);
  return rows;
}

const filesWithContext = new WeakMap<
  ReviewRenderableFile,
  { readonly opened: OpenedFile; readonly file: ReviewRenderableFile }
>();

function withContext(
  parsed: ReviewParsedDiff,
  opened: ReadonlyMap<string, OpenedFile>,
): ReviewParsedDiff {
  if (parsed.kind !== "files") return parsed;
  return {
    ...parsed,
    files: parsed.files.map((file) => {
      const { hunks } = file;
      if (!hunks?.length || file.notice || file.withheld) return file;
      if (file.changeType === "new" || file.changeType === "deleted") return file;
      const context = opened.get(file.id) ?? UNOPENED;
      const known = filesWithContext.get(file);
      if (known?.opened === context) return known.file;
      const expanded = { ...file, rows: rowsWithContext(file, hunks, context) };
      filesWithContext.set(file, { opened: context, file: expanded });
      return expanded;
    }),
  };
}

/** `shown` with a row for each run of lines the patch leaves out, and what the reader opened. */
export function usePullRequestDiffContext(input: {
  readonly params: PullRequestDiffParams;
  /** The diff as the host sent it, which the loaded files are checked against. */
  readonly source: ReviewParsedDiff;
  readonly shown: ReviewParsedDiff;
  /** The diff the opened lines belong to; another starts with none. */
  readonly scope: string;
}) {
  const { params, source, shown, scope } = input;
  const { environmentId, input: reference } = pullRequestTarget(params);
  const allowed = useAtomValue(pullRequests.diffFileContents.permissionAtom(environmentId));
  const [state, setState] = useState({ scope, files: NO_FILES });
  const files = state.scope === scope ? state.files : NO_FILES;
  const parsed = useMemo(
    () => (allowed ? withContext(shown, files) : shown),
    [allowed, shown, files],
  );
  const shownScope = useRef(scope);
  // Lets a late reply see that another diff is shown by now.
  useEffect(() => {
    shownScope.current = scope;
  }, [scope]);
  const update = (fileId: string, change: (opened: OpenedFile) => OpenedFile) =>
    setState((current) => {
      const opened = current.scope === scope ? current.files : NO_FILES;
      return {
        scope,
        files: new Map(opened).set(fileId, change(opened.get(fileId) ?? UNOPENED)),
      };
    });
  /** Like `update`, but a reply for a diff the reader has left opens nothing. */
  const settle = (fileId: string, change: (opened: OpenedFile) => OpenedFile) =>
    setState((current) => {
      if (current.scope !== scope) return current;
      const opened = current.files.get(fileId) ?? UNOPENED;
      return { scope, files: new Map(current.files).set(fileId, change(opened)) };
    });
  const pressed = (opened: OpenedFile, gap: number) =>
    new Map(opened.presses).set(gap, (opened.presses.get(gap) ?? 0) + 1);

  const open = async (file: ReviewRenderableFile, gap: number) => {
    const opened = files.get(file.id) ?? UNOPENED;
    if (opened.loadingGap !== null) return;
    if (opened.lines !== null) {
      update(file.id, (current) => ({ ...current, presses: pressed(current, gap) }));
      return;
    }
    update(file.id, (current) => ({ ...current, loadingGap: gap }));
    const result = await runAtomCommand(
      appAtomRegistry,
      pullRequests.diffFileContents,
      {
        environmentId,
        input: {
          ...reference,
          ...(params.commit ? { commit: params.commit } : {}),
          changeType: file.changeType,
          oldPath: file.previousPath ?? file.path,
          newPath: file.path,
        },
      },
      { reportFailure: false },
    );
    const failure =
      result._tag === "Failure"
        ? commandError(result)
        : reproducesPatch(diffReviewFile(file), result.value.oldContents, result.value.newContents)
          ? null
          : mNow(
              msg("This file changed since the diff was loaded. Refresh the diff to expand it."),
            );
    if (failure !== null || result._tag === "Failure") {
      settle(file.id, (current) => ({ ...current, loadingGap: null }));
      if (shownScope.current === scope)
        alert(mNow(msg("Couldn't expand unchanged lines")), failure ?? "");
      return;
    }
    const lines = result.value.newContents.split("\n");
    if (lines.at(-1) === "") lines.pop();
    settle(file.id, (current) => ({ presses: pressed(current, gap), loadingGap: null, lines }));
  };

  return {
    parsed,
    /** Opens lines at a pressed row; false when the row is not one of these. */
    press: (fileId: string, rowId: string): boolean => {
      const gap = Number(rowId.slice(gapRowId(fileId, 0).length - 1));
      if (rowId !== gapRowId(fileId, gap)) return false;
      const file =
        source.kind === "files" ? source.files.find((entry) => entry.id === fileId) : undefined;
      if (file) void open(file, gap);
      return true;
    },
  };
}
