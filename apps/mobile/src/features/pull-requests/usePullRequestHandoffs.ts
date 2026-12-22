import {
  buildPullRequestReferenceContext,
  makePullRequestCommentHandoffs,
  type PullRequestChatSubject,
  type PullRequestFinding,
  type PullRequestHandoff,
} from "@t3tools/client-runtime/pull-request-handoff";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";

import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { usePullRequestThreads } from "./usePullRequestThreads";

const { buildFixFindingHandoff, buildPullRequestCommentContext } =
  makePullRequestCommentHandoffs(markdownHtmlComments);

/** Where a handoff goes: the chat the change request was opened from, a linked thread or a new one. */
export type PullRequestHandoffDestination = { readonly linkedThreadId: string } | "new" | "origin";

/** The destination a `task:thread` menu id names; a chat it was opened from wins over the menu. */
export function pullRequestHandoffDestination(
  agent: Pick<PullRequestHandoffs, "origin">,
  menuId: string,
): PullRequestHandoffDestination {
  if (agent.origin !== null) return "origin";
  const separator = menuId.indexOf(":");
  const threadId = separator < 0 ? "new" : menuId.slice(separator + 1);
  return threadId === "new" ? "new" : { linkedThreadId: threadId };
}

/** Hands comments, conversations and selected lines of a change request to an agent's composer. */
export function usePullRequestHandoffs(
  params: PullRequestParams,
  pr: PullRequestDetail | null,
  options?: { readonly fromSheet?: boolean },
) {
  const links = usePullRequestThreads(params, pr, undefined, options);
  const activity = useEnvironmentQuery(composerPullRequests.activity(pullRequestTarget(params)));
  const { origin, handOff } = links;
  const send = (
    destination: PullRequestHandoffDestination,
    build: (pr: PullRequestDetail, inThisThread: boolean) => PullRequestHandoff,
  ) => {
    const thread =
      destination === "origin"
        ? origin
        : destination === "new"
          ? null
          : { environmentId: links.environmentId, threadId: destination.linkedThreadId };
    return handOff(thread, (pr) => build(pr, thread !== null));
  };
  return {
    /** Null when the reader has to choose a thread. */
    origin,
    threads: links.threads,
    canAsk: links.canAsk,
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
