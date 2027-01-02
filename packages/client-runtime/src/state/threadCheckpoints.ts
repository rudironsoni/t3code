import type {
  CheckpointId,
  CommandId,
  RunAttemptId,
  CheckpointRef,
  CheckpointScopeId,
  MessageId,
  RunId,
} from "@t3tools/contracts/baseSchemas";
import {
  findProviderHandoffAtRewindBoundary,
  type OrchestrationV2Checkpoint,
  type OrchestrationV2CheckpointFileTotals,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2UserMessageInputIntent,
} from "@t3tools/contracts/orchestrationV2";
import { msg } from "gt-i18n";
import { translatableError } from "../errors/translatable.ts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import { needsWorkspaceBasenameLookup } from "../workspaceBasenameLookup.ts";
import { selectCaptainConversation } from "./captain.ts";
import { threadRuntimeIsActive, type ThreadOutline, type ThreadStructure } from "./models.ts";
import { deriveThreadStructureRuntime } from "./threadExecution.ts";
import type { ThreadHistoryGapSeam } from "./threadHistoryMerge.ts";
import {
  deriveTurnRepositoryChanges,
  isRelativePathInsideFolder,
  repositoryCheckpointScopeIds,
  repositoryFilePath,
  type TurnRepositoryChanges,
} from "./threadRepositories.ts";

export function findRevertCheckpoint(
  projection:
    | Pick<OrchestrationV2ThreadProjection, "checkpoints" | "checkpointScopes">
    | null
    | undefined,
  turnCount: number | undefined,
) {
  if (projection == null || turnCount === undefined) return undefined;
  const repositories = repositoryCheckpointScopeIds(projection.checkpointScopes);
  return projection.checkpoints.findLast(
    (checkpoint) =>
      !repositories.has(checkpoint.scopeId) &&
      checkpoint.status !== "stale" &&
      (checkpoint.appRunOrdinal === turnCount ||
        (checkpoint.appRunOrdinal === null &&
          checkpoint.ordinalWithinScope === turnCount &&
          (turnCount === 0 || checkpoint.conversationOnly === true))),
  );
}

export interface ThreadCheckpointSummary {
  readonly checkpointId?: CheckpointId;
  readonly scopeId?: CheckpointScopeId;
  readonly runId: RunId;
  readonly checkpointTurnCount: number;
  readonly checkpointRef: CheckpointRef;
  readonly status: "ready" | "missing" | "error" | "stale";
  /** A prefix of the changed files when `filesTotal` is set; see `changedFileTotals`. */
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly kind: string;
    readonly additions: number;
    readonly deletions: number;
  }>;
  readonly filesTotal?: OrchestrationV2CheckpointFileTotals;
  /**
   * Tracked repositories this turn changed, by name; set only when there are any. `files` above
   * stays the thread folder's own, so a turn can have repositories while `status` is `missing`.
   */
  readonly repositories?: ReadonlyArray<TurnRepositoryChanges>;
  readonly assistantMessageId: MessageId | null;
  readonly completedAt: string;
}

export function deriveThreadCheckpointSummaries(
  projection: Pick<OrchestrationV2ThreadProjection, "checkpoints" | "messages"> &
    Partial<Pick<OrchestrationV2ThreadProjection, "checkpointScopes">>,
): ReadonlyArray<ThreadCheckpointSummary> {
  const repositoriesByRun =
    projection.checkpointScopes === undefined
      ? undefined
      : deriveTurnRepositoryChanges({
          checkpoints: projection.checkpoints,
          checkpointScopes: projection.checkpointScopes,
        });
  let assistantMessageIdsByRun: Map<RunId, MessageId | null | undefined> | undefined;
  let nextMessageIndex = -1;
  return projection.checkpoints.flatMap((checkpoint) => {
    // A revert keeps the checkpoints of the turns it discarded, marked stale.
    if (
      checkpoint.appRunOrdinal === null ||
      checkpoint.runId === null ||
      checkpoint.status === "stale"
    )
      return [];
    const messages = projection.messages;
    if (assistantMessageIdsByRun === undefined) {
      assistantMessageIdsByRun = new Map();
      for (const entry of projection.checkpoints) {
        if (entry.appRunOrdinal !== null && entry.runId !== null) {
          assistantMessageIdsByRun.set(entry.runId, undefined);
        }
      }
      nextMessageIndex = messages.length - 1;
    }
    // Resume the reverse scan only as far as this checkpoint needs. Recent
    // checkpoints must not force a traversal of unrelated older history.
    while (nextMessageIndex >= 0 && assistantMessageIdsByRun.get(checkpoint.runId) === undefined) {
      const message = messages[nextMessageIndex--]!;
      const { runId, role } = message;
      if (
        role === "assistant" &&
        runId !== null &&
        assistantMessageIdsByRun.has(runId) &&
        assistantMessageIdsByRun.get(runId) === undefined
      ) {
        assistantMessageIdsByRun.set(runId, message.id ?? null);
      }
    }
    const assistantMessageId = assistantMessageIdsByRun.get(checkpoint.runId) ?? null;
    const repositories = repositoriesByRun?.get(checkpoint.runId);
    return [
      {
        checkpointId: checkpoint.id,
        scopeId: checkpoint.scopeId,
        runId: checkpoint.runId,
        checkpointTurnCount: checkpoint.appRunOrdinal,
        checkpointRef: checkpoint.ref,
        status: checkpoint.status,
        files: checkpoint.files,
        ...(checkpoint.filesTotal === undefined ? {} : { filesTotal: checkpoint.filesTotal }),
        ...(repositories === undefined ? {} : { repositories }),
        assistantMessageId,
        completedAt: DateTime.formatIso(checkpoint.capturedAt),
      },
    ];
  });
}

interface ChangedPaths {
  readonly paths: ReadonlySet<string>;
  /** A turn that lists only some of its files can hide another file with the same name. */
  readonly truncated: boolean;
}

// Every file link in every mounted reply asks; a checkpoint summary never changes once it lands.
const changedPathsBySummary = new WeakMap<object, ChangedPaths>();

function changedPathsOf(
  summary: Pick<ThreadCheckpointSummary, "files" | "filesTotal"> & {
    readonly repositories?: ReadonlyArray<
      Pick<TurnRepositoryChanges, "cwd" | "relativePath" | "files" | "filesTotal">
    >;
  },
): ChangedPaths {
  const cached = changedPathsBySummary.get(summary);
  if (cached !== undefined) return cached;
  // Links resolve in the thread's folder, so a repository outside it neither matches nor hides one.
  const repositories = (summary.repositories ?? []).filter(
    (repository): repository is typeof repository & { readonly relativePath: string } =>
      repository.relativePath !== undefined &&
      isRelativePathInsideFolder(repository.relativePath, repository.cwd),
  );
  const changed: ChangedPaths = {
    paths: new Set([
      ...summary.files.map((file) => file.path),
      ...repositories.flatMap(({ relativePath, files }) =>
        files.map((file) => repositoryFilePath(relativePath, file.path)),
      ),
    ]),
    truncated:
      summary.filesTotal !== undefined ||
      repositories.some((repository) => repository.filesTotal !== undefined),
  };
  changedPathsBySummary.set(summary, changed);
  return changed;
}

/**
 * The latest turn that changed a chat file link's path, and that file's path in its diff. A bare
 * name (`user.ts`) can mean a file anywhere in the tree, as the files viewer reads it, so it counts
 * when exactly one changed file ends with it; a path must match exactly, less any leading `./`.
 */
export function findLatestTurnChangingFile<
  Summary extends Pick<ThreadCheckpointSummary, "files" | "filesTotal"> & {
    readonly repositories?: ReadonlyArray<
      Pick<TurnRepositoryChanges, "cwd" | "relativePath" | "files" | "filesTotal">
    >;
  },
>(
  summaries: ReadonlyArray<Summary>,
  writtenPath: string,
): { readonly summary: Summary; readonly path: string } | null {
  // Checkpoints list `src/foo.ts`; a link can say `./src/foo.ts`.
  const linkPath = writtenPath.replace(/^(?:\.\/)+/, "");
  for (let index = summaries.length - 1; index >= 0; index--) {
    const summary = summaries[index]!;
    const { paths, truncated } = changedPathsOf(summary);
    let found: ReadonlyArray<string> = [];
    if (paths.has(linkPath)) found = [linkPath];
    else if (needsWorkspaceBasenameLookup(linkPath)) {
      const suffix = `/${linkPath}`;
      const matches: Array<string> = [];
      for (const changed of paths) if (changed.endsWith(suffix)) matches.push(changed);
      found = matches;
    }
    const [path] = found;
    if (found.length === 1 && path !== undefined && (path === linkPath || !truncated)) {
      return { summary, path };
    }
    // Never fall back to an older turn past an ambiguous or incomplete one.
    if (found.length > 0 || truncated) return null;
  }
  return null;
}

type RewindVisibility = {
  readonly visibility: OrchestrationV2ThreadProjection["visibleTurnItems"][number]["visibility"];
  readonly item: { readonly ordinal: number };
};

type RewindTimelineEntry =
  | {
      readonly kind: "message";
      readonly projectedItem?: RewindVisibility | undefined;
      readonly message: {
        readonly id: MessageId;
        readonly role: string;
        readonly runId?: RunId | null | undefined;
        readonly inputIntent?: OrchestrationV2UserMessageInputIntent | undefined;
      };
    }
  | {
      readonly kind: "work";
      readonly entry: {
        readonly itemType?: string | undefined;
        readonly projectedItem?: RewindVisibility | undefined;
        readonly runId?: RunId | null | undefined;
      };
    }
  | {
      readonly kind:
        | "proposed-plan"
        | "html-render"
        | "home-widget"
        | "sent-message"
        | "mcp-app"
        | "event";
    };

// Run ordinals keep increasing after a rewind. A predecessor is a local run that is still in the
// thread, also one that a captain's chat leaves out.
export function deriveRevertTurnCountByUserMessageId(input: {
  readonly timelineEntries: ReadonlyArray<RewindTimelineEntry>;
  readonly checkpoints: ReadonlyArray<
    Pick<ThreadCheckpointSummary, "runId" | "checkpointTurnCount" | "status"> &
      Partial<ThreadCheckpointSummary>
  >;
  readonly historyGaps?: ReadonlyArray<ThreadHistoryGapSeam> | undefined;
  readonly threadStartCheckpointAvailable: boolean;
  readonly availableRevertTurnCounts?: ReadonlyMap<RunId | null, number> | undefined;
  readonly unsettledRunId?: RunId | null;
}): Map<MessageId, number> {
  const turnCountByRunId =
    input.availableRevertTurnCounts ??
    new Map(
      input.checkpoints
        .filter(isRewindableCheckpoint)
        .map((checkpoint) => [checkpoint.runId, checkpoint.checkpointTurnCount]),
    );
  // A captain's chat leaves out the turns its threads started, and an edit must not undo them.
  // A settled run has a checkpoint even when its turn never started.
  const turnCountBefore = new Map<RunId, number>();
  let before = 0;
  for (const { runId } of [...input.checkpoints].sort(
    (a, b) => a.checkpointTurnCount - b.checkpointTurnCount,
  )) {
    turnCountBefore.set(runId, before);
    before = turnCountByRunId.get(runId) ?? before;
  }
  const targetByRunId = new Map<RunId, number | undefined>();
  const byUserMessageId = new Map<MessageId, number>();
  const historyGaps = input.historyGaps ?? [];
  let nextGap = 0;
  let previousRunId: RunId | null = null;
  for (const entry of input.timelineEntries) {
    // Inherited history belongs to the source thread, not our checkpoint scope.
    if (entry.kind !== "message" && entry.kind !== "work") continue;
    const projectedItem =
      entry.kind === "message" ? entry.projectedItem : entry.entry.projectedItem;
    if (projectedItem?.visibility === "inherited") continue;
    const ordinal = projectedItem?.item.ordinal;
    if (
      ordinal !== undefined &&
      nextGap < historyGaps.length &&
      ordinal >= historyGaps[nextGap]!.ordinal
    ) {
      while (nextGap < historyGaps.length && ordinal >= historyGaps[nextGap]!.ordinal) nextGap += 1;
      previousRunId = null;
      targetByRunId.clear();
    }
    const runId =
      entry.kind === "message"
        ? entry.message.runId
        : entry.entry.itemType === "notification"
          ? entry.entry.runId
          : null;
    if (runId == null) continue;
    if (!targetByRunId.has(runId)) {
      targetByRunId.set(
        runId,
        previousRunId === null
          ? nextGap === 0 &&
            input.threadStartCheckpointAvailable &&
            (input.availableRevertTurnCounts?.has(null) ?? true)
            ? 0
            : undefined
          : turnCountByRunId.get(previousRunId),
      );
      previousRunId = runId;
    }
    if (entry.kind !== "message") continue;
    const { message } = entry;
    if (message.role !== "user" || message.runId === input.unsettledRunId) continue;
    if (message.inputIntent !== "turn_start" && message.inputIntent !== "queued_turn") continue;
    const target = targetByRunId.get(runId);
    if (target === undefined) continue;
    byUserMessageId.set(message.id, Math.max(target, turnCountBefore.get(runId) ?? 0));
  }
  return byUserMessageId;
}

// A missing or failed snapshot (no git, a side chat, a capture error) still pins a
// conversation position; only restoring files needs a ready one.
function isRewindableCheckpoint(checkpoint: Pick<OrchestrationV2Checkpoint, "status">) {
  return checkpoint.status !== "stale";
}

export function hasThreadStartCheckpoint(
  projection: ThreadStructure | null,
  hasMoreHistory: boolean,
) {
  if (!projection || !findRevertCheckpoint(projection, 0)) return false;
  // The current fork's marker separates the paged parent prefix from all local runs.
  return (
    !hasMoreHistory ||
    projection.visibleTurnItems.some(
      (row) =>
        row.visibility === "synthetic" &&
        row.item.type === "fork" &&
        row.item.targetThreadId === projection.thread.id,
    )
  );
}

/** The turn count each sent user message rewinds to, for a client's "Edit from here" control. */
export function deriveThreadRewindTargets(
  projection: ThreadStructure,
  history: {
    readonly hasMoreHistory: boolean;
    readonly gaps?: ReadonlyArray<ThreadHistoryGapSeam> | undefined;
  },
) {
  // A quiet row holds every field; its type only hides those that change while a reply streams.
  const rows = selectCaptainConversation(
    projection.visibleTurnItems as ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
    projection.thread.captain,
  );
  const entries = rows.flatMap<RewindTimelineEntry>((row) => {
    const item = row.item;
    switch (item.type) {
      case "user_message":
      case "assistant_message":
        return [
          {
            kind: "message",
            projectedItem: row,
            message: {
              id: item.messageId,
              role: item.type === "user_message" ? "user" : "assistant",
              runId: item.runId,
              inputIntent: item.type === "user_message" ? item.inputIntent : undefined,
            },
          },
        ];
      case "notification":
        return [
          {
            kind: "work",
            entry: { itemType: "notification", projectedItem: row, runId: item.runId },
          },
        ];
      default:
        return [];
    }
  });
  const repositories = repositoryCheckpointScopeIds(projection.checkpointScopes);
  return deriveRevertTurnCountByUserMessageId({
    timelineEntries: entries,
    checkpoints: projection.checkpoints.flatMap(({ scopeId, runId, appRunOrdinal, status }) =>
      runId === null || appRunOrdinal === null || status === "stale" || repositories.has(scopeId)
        ? []
        : [{ runId, checkpointTurnCount: appRunOrdinal, status }],
    ),
    availableRevertTurnCounts: deriveAvailableRevertTurnCounts(projection),
    historyGaps: history.gaps,
    threadStartCheckpointAvailable: hasThreadStartCheckpoint(projection, history.hasMoreHistory),
  });
}

/**
 * Whether `current` still rewinds `messageId` to the checkpoint confirmed from `confirmed`: nothing
 * runs, and neither the provider session, the latest run, the target nor the checkpoint moved.
 */
export function rewindStillCurrent(input: {
  readonly confirmed: ThreadStructure;
  readonly current: ThreadStructure | null;
  readonly currentTargets: (current: ThreadStructure) => ReadonlyMap<MessageId, number>;
  readonly messageId: MessageId;
  readonly turnCount: number;
  readonly checkpointId: CheckpointId;
}): boolean {
  const { confirmed, current } = input;
  return (
    current !== null &&
    !threadRuntimeIsActive(deriveThreadStructureRuntime(current)) &&
    current.thread.activeProviderThreadId === confirmed.thread.activeProviderThreadId &&
    current.runs.at(-1)?.id === confirmed.runs.at(-1)?.id &&
    input.currentTargets(current).get(input.messageId) === input.turnCount &&
    findRevertCheckpoint(current, input.turnCount)?.id === input.checkpointId
  );
}

/** A visible predecessor pins a rewind through its provider turn or the first destination handoff. */
export function deriveAvailableRevertTurnCounts(projection: ThreadOutline | null) {
  const available = new Map<RunId | null, number>();
  const providerThread = projection?.providerThreads.find(
    (candidate) => candidate.id === projection.thread.activeProviderThreadId,
  );
  if (
    !providerThread?.providerSessionId ||
    providerThread.providerInstanceId !== projection?.thread.modelSelection.instanceId
  )
    return available;
  available.set(null, 0);
  const captured = new Set(
    projection.checkpoints.flatMap((checkpoint) =>
      checkpoint.runId !== null &&
      checkpoint.appRunOrdinal !== null &&
      checkpoint.status !== "stale"
        ? [checkpoint.runId]
        : [],
    ),
  );
  const attemptsById = new Map(projection.attempts.map((attempt) => [attempt.id, attempt]));
  const providerTurnsById = new Map<
    OrchestrationV2ProviderTurn["id"],
    OrchestrationV2ProviderTurn
  >();
  const latestTurnByAttempt = new Map<RunAttemptId, OrchestrationV2ProviderTurn>();
  for (const turn of projection.providerTurns) {
    providerTurnsById.set(turn.id, turn);
    if (turn.runAttemptId === null) continue;
    const latest = latestTurnByAttempt.get(turn.runAttemptId);
    if (latest === undefined || turn.ordinal > latest.ordinal) {
      latestTurnByAttempt.set(turn.runAttemptId, turn);
    }
  }
  for (const run of projection.runs) {
    if (
      providerThread.firstRunOrdinal === run.ordinal + 1 &&
      findProviderHandoffAtRewindBoundary(providerThread, run, projection.contextHandoffs)?.delivery
        ?.status === "inline" &&
      findRevertCheckpoint(projection, run.ordinal)?.conversationOnly
    ) {
      available.set(run.id, run.ordinal);
    }
    // A provider that rewinds its own thread leaves checkpoints without a snapshot as they are.
    if (run.status === "rolled_back") continue;
    if (run.activeAttemptId === null || !captured.has(run.id)) continue;
    const attempt = attemptsById.get(run.activeAttemptId);
    const providerTurn =
      latestTurnByAttempt.get(run.activeAttemptId) ??
      (attempt?.providerTurnId == null ? undefined : providerTurnsById.get(attempt.providerTurnId));
    // A ready file checkpoint alone cannot restore the provider conversation.
    if (providerTurn?.providerThreadId === providerThread.id) available.set(run.id, run.ordinal);
  }
  return available;
}

export async function waitForRevertedMessage(
  readProjection: () => ThreadStructure | null,
  subscribe: (inspect: () => void) => () => void,
  turnCount: number,
  requestId: CommandId,
  revert: () => Promise<void>,
  timeoutMs = 120_000,
): Promise<ReadonlyArray<string>> {
  const initial = readProjection();
  const providerThreadId = initial?.thread.activeProviderThreadId;
  const initialProviderThread = initial?.providerThreads.find(
    (providerThread) => providerThread.id === providerThreadId,
  );
  const initialProviderThreadIds = new Set(initial?.providerThreads.map((thread) => thread.id));
  // Paging can omit the source run. Rollback commits the entire settled suffix atomically.
  const witness = initial?.runs.reduce<(typeof initial.runs)[number] | undefined>((latest, run) => {
    if (
      run.ordinal <= turnCount ||
      (run.status !== "completed" &&
        run.status !== "interrupted" &&
        run.status !== "failed" &&
        run.status !== "cancelled")
    )
      return latest;
    return latest === undefined || run.ordinal > latest.ordinal ? run : latest;
  }, undefined);
  if (witness === undefined) {
    throw translatableError(msg("The thread has changed. Select a message to rewind again."));
  }
  return new Promise<ReadonlyArray<string>>((resolve, reject) => {
    let settled = false;
    let accepted = false;
    let unsubscribe = () => {};
    let cancelTimeout = () => {};
    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      cancelTimeout();
      unsubscribe();
      if (error !== undefined) return reject(error);
      const unrestored = readProjection()?.thread.rollbackUnrestored;
      resolve(unrestored?.requestId === requestId ? unrestored.repositories : []);
    };
    const inspect = () => {
      const thread = readProjection();
      if (!thread) return;
      const failure = thread.thread.rollbackFailure;
      if (failure?.requestId === requestId) {
        finish(new Error(failure.message));
        return;
      }
      if (
        accepted &&
        thread.providerThreads.some(
          (providerThread) =>
            (providerThread.id === providerThreadId ||
              // Claude resets to a fresh root session when rewinding to thread start.
              ((turnCount === 0 || initialProviderThread?.firstRunOrdinal === turnCount + 1) &&
                providerThread.ownerNodeId === null &&
                providerThread.appThreadId === initial?.thread.id &&
                providerThread.providerInstanceId === initialProviderThread?.providerInstanceId &&
                !initialProviderThreadIds.has(providerThread.id))) &&
            providerThread.lastRunOrdinal === (turnCount === 0 ? null : turnCount),
        ) &&
        thread.runs.some((run) => run.id === witness.id && run.status === "rolled_back")
      )
        finish();
    };
    unsubscribe = subscribe(inspect);
    const timeout = Effect.runFork(
      Effect.sleep(timeoutMs).pipe(
        Effect.andThen(
          Effect.sync(() =>
            finish(translatableError(msg("Timed out waiting for the thread to rewind."))),
          ),
        ),
      ),
    );
    cancelTimeout = () => void Effect.runFork(Fiber.interrupt(timeout));
    Promise.resolve()
      .then(revert)
      .then(() => {
        accepted = true;
        inspect();
      }, finish);
  });
}
