import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  planThreadPullRequestMutation,
  threadPullRequestLinkMode,
} from "@t3tools/client-runtime/thread-pull-request-compatibility";
import {
  normalizeThreadPullRequestKey,
  threadPullRequestKeysEqual,
  visibleThreadPullRequests,
} from "@t3tools/client-runtime/thread-pull-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { select, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig } from "../../state/entities";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { usePullRequestConnected } from "./usePullRequestConnected";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";

/** Links the change request at `url` to threads of its own environment, and unlinks it. */
export function usePullRequestLinking(params: PullRequestParams, url: string | undefined) {
  const gt = useGT();
  const m = useMessages();
  const target = pullRequestTarget(params);
  const { environmentId } = target;
  const capabilities = useEnvironmentServerConfig(environmentId)?.environment.capabilities;
  const mode = threadPullRequestLinkMode(capabilities);
  const connected = usePullRequestConnected(environmentId);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const link = useAtomCommand(threadEnvironment.linkPullRequest, { reportFailure: false });
  const unlink = useAtomCommand(threadEnvironment.unlinkPullRequest, { reportFailure: false });
  const running = useRef(false);
  const [pending, setPending] = useState<ThreadId | null>(null);
  const parsed = url === undefined ? undefined : sourceControlClients.parseChangeRequestUrl(url);
  const reference = parsed?.link;
  const available = mode !== "unsupported" && reference !== undefined && connected && canOperate;

  const isLinked = (
    thread: { readonly pullRequests?: readonly ThreadPullRequestLink[] | undefined } | null,
  ) =>
    thread !== null &&
    reference !== undefined &&
    mode !== "unsupported" &&
    visibleThreadPullRequests(thread.pullRequests ?? []).some((entry) =>
      threadPullRequestKeysEqual(entry, reference),
    );

  const setLinked = async (threadId: ThreadId, linked: boolean) => {
    if (!available || url === undefined || running.current) return;
    const mutation = planThreadPullRequestMutation({
      capabilities,
      threadId,
      reference: { ...reference, url },
      linked,
    });
    if (mutation === null) return;
    running.current = true;
    setPending(threadId);
    const result = await (mutation.type === "thread.pull-request.link"
      ? link({ environmentId, input: mutation.input })
      : unlink({ environmentId, input: mutation.input }));
    running.current = false;
    setPending(null);
    if (result._tag === "Success") {
      if (mode === "multiple")
        appAtomRegistry.refresh(
          composerPullRequests.linkedThreads({
            environmentId,
            input: { ...target.input, ...normalizeThreadPullRequestKey(reference) },
          }),
        );
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const term = changeRequestTermKind(
      sourceControlClients.findByChangeRequestUrl(url)?.changeRequest ??
        sourceControlClients.get(undefined).changeRequest,
    );
    Dialog.alert(
      linked
        ? gt`${select(
            { term },
            {
              mr: "Couldn't link this merge request",
              cr: "Couldn't link this change request",
              other: "Couldn't link this pull request",
            },
          )}`
        : gt`${select(
            { term },
            {
              mr: "Couldn't unlink this merge request",
              cr: "Couldn't unlink this change request",
              other: "Couldn't unlink this pull request",
            },
          )}`,
      errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Try again.`,
    );
  };

  return { available, environmentId, isLinked, setLinked, pending };
}
