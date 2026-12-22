import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useMemo, useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { supportsNativeReviewDiffTools } from "../diffs/nativeReviewDiffSurface";
import type { NativeReviewDiffFile } from "../diffs/nativeReviewDiffTypes";
import type { ReviewParsedDiff } from "../review/reviewModel";
import {
  pullRequestContextLines,
  UNOPENED_FILE_CONTEXT,
  withPullRequestDiffContext,
  type OpenedFileContext,
} from "./pullRequestDiffContext";

/** Opens the unchanged lines around a diff's changes, a press at a time. */
export function usePullRequestDiffContext(parsed: ReviewParsedDiff) {
  const gt = useGT();
  const [supported] = useState(supportsNativeReviewDiffTools);
  const [opened, setOpened] = useState<ReadonlyMap<string, OpenedFileContext>>(() => new Map());
  const update = (fileId: string, change: (context: OpenedFileContext) => OpenedFileContext) =>
    setOpened((current) =>
      new Map(current).set(fileId, change(current.get(fileId) ?? UNOPENED_FILE_CONTEXT)),
    );
  const open = async (native: NativeReviewDiffFile, gap: number) => {
    const file =
      parsed.kind === "files" ? parsed.files.find((entry) => entry.id === native.id) : undefined;
    const context = opened.get(native.id) ?? UNOPENED_FILE_CONTEXT;
    if (!file || !native.loadContents || context.loadingGap !== null) return;
    let { lines } = context;
    if (!lines) {
      update(native.id, (current) => ({ ...current, loadingGap: gap }));
      const settled = await settlePromise(async () => native.loadContents?.());
      const failure = AsyncResult.isFailure(settled) ? squashAtomCommandFailure(settled) : null;
      lines =
        AsyncResult.isSuccess(settled) && settled.value
          ? pullRequestContextLines(file, settled.value)
          : null;
      if (!lines) {
        update(native.id, (current) => ({ ...current, loadingGap: null }));
        Dialog.alert(
          gt`Could not expand lines`,
          failure instanceof Error
            ? failure.message
            : gt`This file changed since the diff was loaded. Refresh the diff to expand it.`,
        );
        return;
      }
    }
    update(native.id, (current) => ({
      lines,
      loadingGap: null,
      presses: new Map(current.presses).set(gap, (current.presses.get(gap) ?? 0) + 1),
    }));
  };
  return {
    parsed: useMemo(
      () => (supported ? withPullRequestDiffContext(parsed, opened) : parsed),
      [parsed, opened, supported],
    ),
    open,
  };
}
