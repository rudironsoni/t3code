import {
  appendHandoff,
  appendHandoffToComposer,
  type PullRequestHandoff,
} from "@t3tools/client-runtime/pull-request-handoff";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { queueComposerDraft } from "../features/thread/Composer.tsx";
import { readComposerDraft, waitForComposerDraftsLoaded } from "./composerDrafts.ts";
import {
  readPendingReviewComments,
  upsertReviewContexts,
  waitForReviewCommentsLoaded,
} from "./reviewComments.ts";

/**
 * Adds a pull request handoff to the thread's draft: its chips beside the composer, its request
 * after the typed text. False, changing nothing, when the draft holds as many chips as it can.
 */
export async function addHandoffToComposer(
  ref: ScopedThreadRef,
  handoff: PullRequestHandoff,
): Promise<boolean> {
  await Promise.all([waitForComposerDraftsLoaded(), waitForReviewCommentsLoaded()]);
  const { text } = readComposerDraft(`${ref.environmentId}:${ref.threadId}`);
  const records = readPendingReviewComments(ref).map((pending) => pending.record);
  const added = appendHandoffToComposer({ text, records }, handoff);
  if (!upsertReviewContexts(ref, added.records)) return false;
  const { prompt } = appendHandoff({ prompt: text, reviewComments: [] }, { prompt: added.request });
  if (prompt !== text) queueComposerDraft(ref, prompt, "append");
  return true;
}
