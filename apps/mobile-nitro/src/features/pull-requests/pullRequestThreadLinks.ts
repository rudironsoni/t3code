import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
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
import { msg, select } from "gt-i18n";
import { useRef, useState } from "react";

import { m as mNow } from "../../i18n/messages.ts";
import { pullRequests } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { threadEnvironment } from "../../state/threads.ts";
import { showAlert } from "../../ui/uikit.ts";
import { usePullRequestActingEnvironment } from "./pullRequestActingEnvironment.ts";
import { changeRequestTerm, changeRequestTermKind } from "./pullRequestActions.ts";
import { pullRequestTarget, type PullRequestParams } from "./pullRequestDiff.ts";
import { usePullRequestConnected } from "./pullRequestPermissions.ts";

/** Links threads of the acting environment to the pull request at `url`, or unlinks them. */
export function usePullRequestThreadLinks(params: PullRequestParams, url: string | null) {
  const { acting } = usePullRequestActingEnvironment(params);
  const { environmentId, projectId } = acting;
  const capabilities = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.capabilities,
  );
  const connected = usePullRequestConnected(environmentId);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const mode = threadPullRequestLinkMode(capabilities);
  const parsed = url === null ? null : sourceControlClients.parseChangeRequestUrl(url);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);

  const isLinked = (thread: { readonly pullRequests?: ReadonlyArray<ThreadPullRequestLink> }) =>
    parsed !== null &&
    visibleThreadPullRequests(thread.pullRequests ?? []).some((entry) =>
      threadPullRequestKeysEqual(entry, parsed.link),
    );

  const setLinked = async (threadId: ThreadId, linked: boolean) => {
    if (parsed === null || url === null || pending.current) return;
    pending.current = true;
    setBusy(true);
    const mutation = planThreadPullRequestMutation({
      capabilities,
      threadId,
      reference: { ...parsed.link, url },
      linked,
    });
    const result =
      mutation === null
        ? null
        : mutation.type === "thread.pull-request.link"
          ? await runAtomCommand(
              appAtomRegistry,
              threadEnvironment.linkPullRequest,
              { environmentId, input: mutation.input },
              { reportFailure: false },
            )
          : await runAtomCommand(
              appAtomRegistry,
              threadEnvironment.unlinkPullRequest,
              { environmentId, input: mutation.input },
              { reportFailure: false },
            );
    pending.current = false;
    setBusy(false);
    if (result?._tag === "Success") {
      if (mode === "multiple") {
        const target = pullRequestTarget({ ...params, environmentId, projectId });
        appAtomRegistry.refresh(
          pullRequests.linkedThreads({
            ...target,
            input: { ...target.input, ...normalizeThreadPullRequestKey(parsed.link) },
          }),
        );
      }
      return;
    }
    if (result !== null && isAtomCommandInterrupted(result)) return;
    const term = changeRequestTermKind(changeRequestTerm(parsed.definition.kind));
    void showAlert(
      linked
        ? mNow(
            msg`Could not link the ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}`,
          )
        : mNow(
            msg`Could not unlink the ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}`,
          ),
      result === null
        ? mNow(msg("This environment does not support linking this pull request."))
        : (errorDisplayMessage(squashAtomCommandFailure(result), mNow) ?? mNow(msg("Try again."))),
    );
  };

  return {
    environmentId,
    available: mode !== "unsupported" && parsed !== null && connected && canOperate,
    busy,
    isLinked,
    setLinked,
  };
}
