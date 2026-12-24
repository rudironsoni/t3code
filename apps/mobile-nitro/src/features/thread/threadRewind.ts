import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import {
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { responseSubagents } from "@t3tools/client-runtime/state/subagentRuntime";
import {
  deriveThreadRewindTargets,
  findRevertCheckpoint,
  rewindStillCurrent,
  waitForRevertedMessage,
} from "@t3tools/client-runtime/state/thread-checkpoints";
import { rewindFileRestore } from "@t3tools/client-runtime/state/thread-repositories";
import type { ThreadFeedMessage } from "@t3tools/client-runtime/work-log/thread-feed";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { CommandId, type MessageId } from "@t3tools/contracts/baseSchemas";
import {
  type ChatAttachment,
  PROVIDER_SEND_TURN_MAX_ATTACHMENTS,
} from "@t3tools/contracts/chatAttachment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { blankCodexQuestionFences } from "@t3tools/shared/codexQuestionBlocks";
import { assistantMarkdownOpening } from "@t3tools/shared/markdownProseText";
import {
  collectComposerContextReferences,
  responseContextRecord,
  stripAttachmentOnlyBootstrapPrompt,
} from "@t3tools/shared/composerContextReferences";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";

import { m as mNow } from "../../i18n/messages.ts";
import { randomUUID, t3Platform } from "../../platform/native.ts";
import { discardAttachmentFiles } from "../../state/attachmentCache.ts";
import {
  type DraftAttachment,
  draftImportsPending,
  readDraftAttachments,
} from "../../state/composerAttachments.ts";
import { filesystemEnvironment } from "../../state/filesystem.ts";
import { refreshAssetUrl } from "../../state/assets.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { readEnvironmentScope } from "../../state/server.ts";
import { withoutAttachmentChips } from "../../state/threadRun.ts";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "../../state/threads.ts";
import { alert, showAlert } from "../../ui/uikit.ts";
import {
  insertComposerReply,
  restoreComposerMessage,
  threadComposerDraftKey,
} from "./Composer.tsx";

const ATTACHMENT_DOWNLOAD_TIMEOUT_MS = 60_000;
const NO_TARGETS: ReadonlyMap<MessageId, number> = new Map();

const busyFamily = Atom.family((_key: string) => Atom.make(false).pipe(Atom.keepAlive));

/** Set while a rewind restores a message; the thread's composer stays locked until it settles. */
export function threadRewindBusyAtom(ref: ScopedThreadRef) {
  return busyFamily(threadKey(ref));
}

const targetsFamily = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  return Atom.make((get) => {
    const thread = get(environmentThreadDetails.quietThreadAtom(ref));
    if (thread === null) return NO_TARGETS;
    return deriveThreadRewindTargets(
      thread.projection,
      get(environmentThreadDetails.historyAtom(ref)),
    );
  }).pipe(Atom.withLabel(`nitro:thread-rewind-targets:${key}`));
});

const noTargets = Atom.make(NO_TARGETS);

/**
 * Whether the message has a checkpoint to rewind to; redraws only when that answer changes. While
 * `enabled` is false nothing derives, so threads that cannot rewind pay nothing.
 */
export function useIsRewindTarget(
  ref: ScopedThreadRef,
  messageId: MessageId,
  enabled: boolean,
): boolean {
  return useAtomValue(enabled ? targetsFamily(threadKey(ref)) : noTargets, (targets) =>
    targets.has(messageId),
  );
}

function readProjection(ref: ScopedThreadRef) {
  return Option.getOrNull(appAtomRegistry.get(environmentThreadDetails.stateAtom(ref)).data);
}

function readTargets(ref: ScopedThreadRef) {
  const projection = readProjection(ref);
  return projection === null
    ? NO_TARGETS
    : deriveThreadRewindTargets(
        projection,
        appAtomRegistry.get(environmentThreadDetails.historyAtom(ref)),
      );
}

/** apps/mobile's reply action: adds a reference to the whole response to the composer. */
export function replyToResponse(ref: ScopedThreadRef, message: ThreadFeedMessage): void {
  const itemId = message.projectedItem?.sourceItemId;
  const opening = assistantMarkdownOpening(blankCodexQuestionFences(message.text));
  if (itemId === undefined || opening === null) return;
  const projection = appAtomRegistry.get(environmentThreadDetails.quietThreadAtom(ref))?.projection;
  const subagents = projection
    ? responseSubagents(
        projection,
        itemId,
        (child) =>
          appAtomRegistry.get(
            environmentThreadShells.threadShellAtom({
              environmentId: child.environmentId ?? ref.environmentId,
              threadId: child.threadId,
            }),
          )?.title,
      )
    : [];
  insertComposerReply(
    ref,
    responseContextRecord({
      itemId,
      subagents,
      citation: {
        version: 1,
        environmentId: ref.environmentId,
        threadId: ref.threadId,
        messageId: message.id,
        ...opening,
      },
    }),
  );
}

/** Copies a sent attachment back into the cache as a draft attachment, which uploads again on send. */
async function downloadAttachment(
  environmentId: ScopedThreadRef["environmentId"],
  attachment: ChatAttachment,
): Promise<DraftAttachment> {
  const failed = new Error(mNow(msg`Could not restore attachment: ${{ name: attachment.name }}`));
  if (attachment.type !== "image" && attachment.type !== "file") {
    throw new Error(mNow(msg("This message has an attachment that cannot be restored.")));
  }
  const url = await refreshAssetUrl(environmentId, {
    _tag: "attachment",
    attachmentId: attachment.id,
    fileName: attachment.name,
    mimeType: attachment.mimeType,
  });
  if (url === null) throw failed;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(ATTACHMENT_DOWNLOAD_TIMEOUT_MS),
  }).catch(() => null);
  if (response === null || !response.ok) throw failed;
  const bytes = await response.arrayBuffer();
  const id = randomUUID();
  const path = `composer-attachments/${id}-${attachment.name.replace(/[/\\]/g, "_")}`;
  await t3Platform()
    .writeCacheFileBytes(path, bytes)
    .catch(() => {
      throw failed;
    });
  return {
    id,
    kind: attachment.type === "image" ? "image" : "file",
    path,
    name: attachment.name,
    mimeType: attachment.mimeType,
    sizeBytes: bytes.byteLength,
    width: 0,
    height: 0,
    thumbnailPath: "",
    // Drafts carry only the pasted-text source; a snapshot's capture details stay with the sent copy.
    ...("source" in attachment &&
    attachment.source !== undefined &&
    "_tag" in attachment.source &&
    attachment.source._tag === "pasted-text"
      ? { source: { _tag: "pasted-text" as const } }
      : {}),
  };
}

/**
 * The message's text and context for the composer. A chip naming one of its attachments goes: the
 * attachment returns to the draft by itself, and its record would name the sent copy.
 */
function restorableContent(message: ThreadFeedMessage) {
  const records = message.context?.records ?? [];
  const text = stripAttachmentOnlyBootstrapPrompt(
    withoutAttachmentChips(message.text, records),
  ).trim();
  const named = new Set(collectComposerContextReferences(text).map((ref) => ref.contextId));
  return { text, records: records.filter((record) => named.has(record.contextId)) };
}

async function restore(input: {
  readonly ref: ScopedThreadRef;
  readonly message: ThreadFeedMessage;
  readonly isCurrent: () => boolean;
  readonly requestRewind: () => Promise<ReadonlyArray<string>>;
}) {
  const { ref, message } = input;
  const busy = threadRewindBusyAtom(ref);
  if (appAtomRegistry.get(busy)) return;
  appAtomRegistry.set(busy, true);
  const key = threadComposerDraftKey(ref);
  const attachments: DraftAttachment[] = [];
  let rewound = false;
  try {
    if (draftImportsPending(key)) {
      throw new Error(mNow(msg("Wait for attachments to finish preparing before rewinding.")));
    }
    const sent = message.attachments ?? [];
    if (readDraftAttachments(key).length + sent.length > PROVIDER_SEND_TURN_MAX_ATTACHMENTS) {
      throw new Error(
        mNow(msg("Make room for this message's attachments in the composer before rewinding.")),
      );
    }
    for (const attachment of sent) {
      attachments.push(await downloadAttachment(ref.environmentId, attachment));
    }
    if (!input.isCurrent()) {
      throw new Error(mNow(msg("The thread has changed. Select a message to rewind again.")));
    }
    const unrestored = await input.requestRewind();
    rewound = true;
    const content = restorableContent(message);
    restoreComposerMessage(ref, { ...content, attachments });
    if (unrestored.length > 0) {
      alert(
        mNow(msg`Some repositories were not rewound: ${{ repositories: unrestored.join(", ") }}`),
        "",
      );
    }
  } catch (error) {
    alert(
      mNow(msg("Failed to revert thread state.")),
      errorDisplayMessage(error, mNow) ?? mNow(msg("Failed to revert thread state.")),
    );
  } finally {
    if (!rewound) discardAttachmentFiles(attachments);
    appAtomRegistry.set(busy, false);
  }
}

/** apps/mobile's "Edit from here": confirms, rewinds the thread, and puts the message back in the composer. */
export async function rewindThreadMessage(
  ref: ScopedThreadRef,
  message: ThreadFeedMessage,
): Promise<void> {
  const busy = threadRewindBusyAtom(ref);
  const projection = readProjection(ref);
  const turnCount = readTargets(ref).get(message.id);
  const checkpoint = findRevertCheckpoint(projection, turnCount);
  if (appAtomRegistry.get(busy) || projection === null || turnCount === undefined || !checkpoint) {
    return;
  }
  const { environmentId, threadId } = ref;
  const worktreePath = appAtomRegistry.get(environmentThreadDetails.worktreePathAtom(ref));
  const taskFolder =
    worktreePath !== null && checkpoint.status === "missing"
      ? await executeAtomQuery(
          appAtomRegistry,
          filesystemEnvironment.taskFolder({ environmentId, input: { worktreePath } }),
          { reportFailure: false },
        )
      : null;
  const restoreFiles =
    worktreePath === null
      ? null
      : rewindFileRestore({
          projection,
          checkpoint,
          taskFolder: taskFolder?._tag === "Success" ? taskFolder.value.taskFolder : null,
        });
  const choice = await showAlert(
    mNow(msg("Edit from here?")),
    restoreFiles === "repositories"
      ? mNow(
          msg(
            "Rewind chat to before this message. Your prompt and attachments return to the composer. Reverting repositories also undoes edits in this thread's repository worktrees.",
          ),
        )
      : restoreFiles === "files"
        ? mNow(
            msg(
              "Rewind chat to before this message. Your prompt and attachments return to the composer. Reverting files also undoes your own edits.",
            ),
          )
        : mNow(
            msg(
              "Rewind chat to before this message. Your prompt and attachments return to the composer.",
            ),
          ),
    [
      { title: mNow(msg("Cancel")), style: "cancel" },
      ...(restoreFiles === null
        ? []
        : [
            {
              title:
                restoreFiles === "repositories"
                  ? mNow(msg("Revert repositories too"))
                  : mNow(msg("Revert files too")),
              style: "destructive" as const,
            },
          ]),
      { title: mNow(msg("Revert and keep changes")) },
    ],
  );
  const keepIndex = restoreFiles === null ? 1 : 2;
  if (choice !== keepIndex && (restoreFiles === null || choice !== 1)) return;
  const revertFiles = choice !== keepIndex;
  const isCurrent = () => {
    return (
      rewindStillCurrent({
        confirmed: projection,
        current: readProjection(ref),
        currentTargets: () => readTargets(ref),
        messageId: message.id,
        turnCount,
        checkpointId: checkpoint.id,
      }) && readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    );
  };
  const state = environmentThreadDetails.stateAtom(ref);
  await restore({
    ref,
    message,
    isCurrent,
    requestRewind: () => {
      const commandId = CommandId.make(randomUUID());
      return waitForRevertedMessage(
        () => readProjection(ref),
        (inspect) => appAtomRegistry.subscribe(state, inspect),
        turnCount,
        commandId,
        async () => {
          const result = await runAtomCommand(
            appAtomRegistry,
            threadEnvironment.revertCheckpoint,
            {
              environmentId,
              input: {
                threadId,
                commandId,
                turnCount,
                restoreFiles: revertFiles,
                checkpointId: checkpoint.id,
                scopeId: checkpoint.scopeId,
              },
            },
            { reportFailure: false },
          );
          if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        },
      );
    },
  });
}
