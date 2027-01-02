import type { PullRequestAgentTask } from "@t3tools/client-runtime/pull-request-agent-tasks";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { MenuAction } from "@react-native-menu/menu";
import type {
  PullRequestDetail,
  PullRequestLinkedThreadsResult,
} from "@t3tools/contracts/pullRequest";
import { mSource, msg, select } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";

export function pullRequestAgentThreadActions(
  threads: PullRequestLinkedThreadsResult["threads"],
  task: PullRequestAgentTask | "chat" | "fix",
  canAsk: boolean,
  resolve: MessageResolver = mSource,
  /** The chat the change request is read from, first in `threads`. */
  currentThreadId?: string,
): MenuAction[] {
  const active: MenuAction[] = [];
  const settled: MenuAction[] = [];
  for (const thread of threads) {
    const action = {
      id: `${task}:${thread.id}`,
      title: thread.title || resolve(msg("Untitled thread")),
      subtitle:
        thread.id === currentThreadId
          ? resolve(msg("Current chat"))
          : thread.archivedAt
            ? resolve(msg("Archived thread"))
            : thread.settled
              ? resolve(msg("Settled thread"))
              : resolve(msg("Continue thread")),
      image: "bubble.left.and.bubble.right",
      attributes: { disabled: task !== "ask" && Boolean(thread.archivedAt) },
    };
    (thread.settled ? settled : active).push(action);
  }
  const startNew = canAsk
    ? [{ id: `${task}:new`, title: resolve(msg("Start a new thread")), image: "plus" }]
    : [];
  const existing = [
    ...active,
    ...(settled.length
      ? [{ id: `${task}:settled`, title: resolve(msg("Settled threads")), subactions: settled }]
      : []),
  ];
  return currentThreadId === undefined ? [...startNew, ...existing] : [...existing, ...startNew];
}

/** Android menus open one level below an action, so its settled threads join the others there. */
export function pullRequestAgentSubactions(
  items: MenuAction[],
  isAndroid: boolean,
  resolve: MessageResolver = mSource,
): MenuAction[] {
  if (!isAndroid) return items;
  return items.flatMap(
    (item) =>
      item.subactions?.map((child) => ({
        ...child,
        title: resolve(msg`Settled: ${{ title: child.title }}`),
      })) ?? [item],
  );
}

export function pullRequestAgentActions(
  pr: PullRequestDetail,
  canWatch: boolean,
  resolve: MessageResolver = mSource,
) {
  const term = changeRequestTermKind(sourceControlClients.get(pr.provider).changeRequest);
  return [
    {
      task: "ask",
      title: resolve(msg("Ask a question")),
      icon: "bubble.left.and.text.bubble.right",
      disabled: false,
    },
    {
      task: "explain",
      title: resolve(
        msg`Explain this ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
      ),
      icon: "book",
      disabled: false,
    },
    {
      task: "feedback",
      title: resolve(msg("Address feedback")),
      icon: "wrench.and.screwdriver",
      disabled: pr.state !== "open",
    },
    {
      task: "conflicts",
      title: resolve(msg("Resolve conflicts")),
      icon: "arrow.triangle.branch",
      disabled: pr.state !== "open" || pr.mergeability !== "conflicting",
    },
    {
      task: "watch",
      title: resolve(
        msg`Watch ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
      ),
      icon: "eye",
      disabled: pr.state !== "open" || !canWatch,
    },
  ] as const;
}
