import {
  buildPullRequestReferenceContext,
  makePullRequestCommentHandoffs,
  type PullRequestChatSubject,
  type PullRequestFinding,
  type PullRequestHandoff,
} from "@t3tools/client-runtime/pull-request-handoff";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";
import { useMessages } from "gt-react-native";
import { Platform } from "react-native";

import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { pullRequestAgentSubactions, pullRequestAgentThreadActions } from "./pullRequestAgentTasks";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { usePullRequestThreads } from "./usePullRequestThreads";

const { buildFixFindingHandoff, buildPullRequestCommentContext } =
  makePullRequestCommentHandoffs(markdownHtmlComments);

/** Where a handoff goes: an existing thread or a new one. */
export type PullRequestHandoffDestination = { readonly threadId: string } | "new";

/** The destination a `task:thread` menu id names. */
export function pullRequestHandoffDestination(menuId: string): PullRequestHandoffDestination {
  const separator = menuId.indexOf(":");
  const threadId = separator < 0 ? "new" : menuId.slice(separator + 1);
  return threadId === "new" ? "new" : { threadId };
}

/** Hands comments, conversations and selected lines of a change request to an agent's composer. */
export function usePullRequestHandoffs(
  params: PullRequestParams,
  pr: PullRequestDetail | null,
  options?: { readonly fromSheet?: boolean },
) {
  const m = useMessages();
  const links = usePullRequestThreads(params, pr, undefined, options);
  const activity = useEnvironmentQuery(composerPullRequests.activity(pullRequestTarget(params)));
  const { origin, handOff } = links;
  // Where the reader can't start work, only the chat it was opened from takes a handoff.
  const threads = links.canAsk
    ? links.threads
    : links.threads.filter((thread) => thread.id === origin?.threadId);
  const send = (
    destination: PullRequestHandoffDestination,
    build: (pr: PullRequestDetail, inThisThread: boolean) => PullRequestHandoff,
  ) => {
    const thread = destination === "new" ? null : links.threadRef(destination.threadId);
    return handOff(thread, (pr) => build(pr, thread !== null));
  };
  return {
    /** Whether there is a thread to pick; without one a handoff starts a new thread. */
    choose: threads.length > 0,
    threadActions: (kind: "chat" | "fix") =>
      pullRequestAgentSubactions(
        pullRequestAgentThreadActions(threads, kind, links.canAsk, m, origin?.threadId),
        Platform.OS === "android",
        m,
      ),
    busy: links.busy,
    available: pr !== null && (origin !== null || links.canAsk),
    send,
    addToChat: (destination: PullRequestHandoffDestination, subject: PullRequestChatSubject) =>
      send(destination, (pr) => {
        const remark = buildPullRequestCommentContext(
          {
            number: pr.number,
            url: pr.url,
            reviewThreads: activity.data?.reviewThreads ?? [],
            reviewThreadsTruncated: activity.data?.reviewThreadsTruncated,
          },
          subject,
        );
        return {
          prompt: "",
          reviewComments: [buildPullRequestReferenceContext(pr), ...(remark ? [remark] : [])],
        };
      }),
    fix: (destination: PullRequestHandoffDestination, finding: PullRequestFinding) =>
      send(destination, (pr, inThisThread) =>
        buildFixFindingHandoff({
          number: pr.number,
          title: pr.title,
          url: pr.url,
          headBranch: pr.headBranch,
          baseBranch: pr.baseBranch,
          state: pr.state,
          isDraft: pr.isDraft,
          finding,
          inThisThread,
        }),
      ),
  };
}

export type PullRequestHandoffs = ReturnType<typeof usePullRequestHandoffs>;
