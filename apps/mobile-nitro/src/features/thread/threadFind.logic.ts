import type { RunId } from "@t3tools/contracts/baseSchemas";
import {
  messageFoldRunId,
  type ThreadFeedEntry,
  type ThreadFeedLatestRun,
  threadFeedEntryMatchesSource,
} from "@t3tools/client-runtime/work-log/thread-feed";

/** Where a find match is: a shown row, a collapsed run to open, or history not loaded yet. */
export type ThreadFindTarget =
  | { readonly kind: "row"; readonly entry: ThreadFeedEntry }
  | {
      readonly kind: "fold";
      readonly runId: RunId;
      readonly deferredWorkItemIds: ReadonlyArray<string> | undefined;
    }
  | { readonly kind: "history" }
  | { readonly kind: "none" };

export function resolveThreadFindTarget(
  feed: ReadonlyArray<ThreadFeedEntry>,
  presented: ReadonlyArray<ThreadFeedEntry>,
  entryId: string,
  latestRun: ThreadFeedLatestRun | null,
  expandedRuns: ReadonlySet<RunId>,
): ThreadFindTarget {
  const entry = presented.find((candidate) => threadFeedEntryMatchesSource(candidate, entryId));
  if (entry !== undefined) return { kind: "row", entry };
  if (!feed.some((candidate) => threadFeedEntryMatchesSource(candidate, entryId))) {
    return { kind: "history" };
  }
  const runId = messageFoldRunId(feed, entryId, presented, latestRun);
  if (runId === null || expandedRuns.has(runId)) return { kind: "none" };
  const fold = presented.find(
    (candidate) => candidate.type === "run-fold" && candidate.runId === runId,
  );
  return {
    kind: "fold",
    runId,
    deferredWorkItemIds: fold?.type === "run-fold" ? fold.deferredWorkItemIds : undefined,
  };
}
