import {
  pullRequestConversationThreads,
  type PullRequestActivity,
  type PullRequestComment,
  type PullRequestConversationThread,
  type PullRequestReviewThread,
} from "@t3tools/contracts/pullRequest";
import {
  parsePullRequestAnchor,
  pullRequestAnchorMatchesUrl,
  resolvePullRequestReviewAnchor,
} from "@t3tools/shared/pullRequestAnchor";

import { type PullRequestChatSubject, visibleBody } from "./pullRequestHandoff.ts";

const isLineThread = (thread: PullRequestConversationThread): thread is PullRequestReviewThread =>
  thread.path !== null;

/**
 * A whole conversation as one remark for the chat, or null when nobody wrote words in it. A thread
 * on the change request itself names no file, so it travels as its first comment with the replies.
 */
export function pullRequestThreadSubject(
  thread: PullRequestConversationThread,
): PullRequestChatSubject | null {
  const written = thread.comments.filter((comment) => visibleBody(comment.body) !== null);
  const [first, ...replies] = written;
  if (first === undefined) return null;
  if (isLineThread(thread)) return { kind: "thread", thread };
  return {
    kind: "comment",
    comment: {
      id: first.id,
      kind: "issue-comment",
      author: first.author,
      body: first.body,
      createdAt: first.createdAt,
      url: first.url,
      path: null,
      reviewState: null,
    },
    replies,
  };
}

/** One comment as a remark for the chat; one that belongs to a conversation takes it along. */
export function pullRequestCommentSubject(
  comment: PullRequestComment,
  threads: ReadonlyArray<PullRequestConversationThread>,
): PullRequestChatSubject | null {
  const thread = threads.find((candidate) =>
    candidate.comments.some((entry) => entry.id === comment.id),
  );
  if (thread !== undefined) return pullRequestThreadSubject(thread);
  return visibleBody(comment.body) === null ? null : { kind: "comment", comment };
}

export type PullRequestLinkedRemark =
  | { readonly kind: "comment"; readonly commentId: string }
  | { readonly kind: "thread"; readonly threadId: string; readonly commentId: string };

/** The comment a followed link names in the loaded activity, in its conversation if it has one. */
export function pullRequestLinkedRemark(
  url: string | null | undefined,
  activity: PullRequestActivity,
): PullRequestLinkedRemark | null {
  const target = parsePullRequestAnchor(url);
  if (target?.kind !== "timeline") return null;
  const threads = pullRequestConversationThreads(activity);
  const anchor = resolvePullRequestReviewAnchor(target.anchor, activity.comments, threads);
  const matches = (comment: { readonly url: string | null }) =>
    pullRequestAnchorMatchesUrl(anchor, comment.url);
  for (const thread of threads) {
    const comment = thread.comments.find(matches);
    if (comment !== undefined)
      return { kind: "thread", threadId: thread.id, commentId: comment.id };
  }
  const comment = activity.comments.find(matches);
  return comment === undefined ? null : { kind: "comment", commentId: comment.id };
}
