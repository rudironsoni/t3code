import { useAtomValue } from "@effect/atom-react";
import { readableFailure } from "@t3tools/client-runtime/pull-request-action-copy";
import {
  pullRequestStackMergeScope,
  pullRequestStackRebaseConfirmation,
  pullRequestStackRebaseScope,
  savedPullRequestStack,
} from "@t3tools/client-runtime/pull-request-stack";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { threadPullRequestLinkMode } from "@t3tools/client-runtime/thread-pull-request-compatibility";
import type { PullRequestDetail, PullRequestStack } from "@t3tools/contracts/pullRequest";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg, select } from "gt-i18n";
import { useCallback, useMemo, useRef, useState } from "react";

import { m as mNow, type MessageResolver, useMessages } from "../../i18n/messages.ts";
import { pullRequests, pullRequestStackAtom } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment } from "../../state/server.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { confirmAction, showAlert } from "../../ui/uikit.ts";
import {
  changeRequestTerm,
  changeRequestTermKind,
  refreshPullRequest,
} from "./pullRequestActions.ts";
import { showBriefToast } from "./pullRequestAgent.ts";
import { pullRequestTarget, type PullRequestParams } from "./pullRequestDiff.ts";
import type { PullRequestPermissions } from "./pullRequestPermissions.ts";

const NO_STACK = Atom.make(AsyncResult.initial<PullRequestStack | null, never>(false));
const NOT_ANSWERED = Atom.make(false);

/**
 * apps/mobile's usePullRequestStack: the host's stack for the pull request, or the one saved on
 * its linked threads while the host has not answered (for navigation only, never a merge).
 */
export function usePullRequestStack(params: PullRequestParams, pr: PullRequestDetail | null) {
  const m = useMessages();
  const linkMode = useAtomValue(serverEnvironment.configValueAtom(params.environmentId), (config) =>
    threadPullRequestLinkMode(config?.environment.capabilities),
  );
  const supported = linkMode === "multiple" && pr?.capabilities.stacks === true;
  const host =
    params.host ?? (pr ? sourceControlClients.parseChangeRequestUrl(pr.url)?.link.host : undefined);
  const reference = useMemo(
    () => ({ ...pullRequestTarget(params).input, ...(host ? { host } : {}) }),
    [params, host],
  );
  const lastSavedRef = useRef<{ readonly key: string; readonly value: PullRequestStack | null }>({
    key: "",
    value: null,
  });
  const saved = useAtomValue(
    environmentThreadShells.navigationThreadShellsAtom,
    useCallback(
      (threads) => {
        const next = savedPullRequestStack(
          threads
            .filter((thread) => thread.environmentId === params.environmentId)
            .flatMap((thread) => thread.pullRequests ?? []),
          reference,
        );
        if (next === null) return null;
        const serialized = JSON.stringify(next);
        if (lastSavedRef.current.key === serialized) return lastSavedRef.current.value;
        lastSavedRef.current = { key: serialized, value: next };
        return next;
      },
      [params.environmentId, reference],
    ),
  );
  const stackAtom = useMemo(
    () =>
      supported
        ? pullRequestStackAtom({ environmentId: params.environmentId, input: reference })
        : NO_STACK,
    [params.environmentId, reference, supported],
  );
  const answeredAtom = useMemo(
    () =>
      supported
        ? pullRequestStackAtom.answered({ environmentId: params.environmentId, input: reference })
        : NOT_ANSWERED,
    [params.environmentId, reference, supported],
  );
  const result = useAtomValue(stackAtom);
  const answered = useAtomValue(answeredAtom);
  const success = result._tag === "Success";
  const stack = success ? result.value : (AsyncResult.getOrElse(result, () => null) ?? saved);
  const error = result._tag === "Failure" ? m(msg("Couldn't load the stack.")) : null;
  const isFresh = supported && success && !result.waiting && answered;
  const supportsStackActions = supported && pr?.capabilities.stackActions === true;
  const refresh = useCallback(() => appAtomRegistry.refresh(stackAtom), [stackAtom]);
  return useMemo(
    () => ({ stack, error, isFresh, supportsStackActions, refresh }),
    [error, isFresh, refresh, stack, supportsStackActions],
  );
}

export type PullRequestStackState = ReturnType<typeof usePullRequestStack>;

/** Rebases every open layer of the stack on the host, as desktop's PullRequestStackMenu does. */
export function usePullRequestStackRebase(
  params: PullRequestParams,
  pr: PullRequestDetail | null,
  state: PullRequestStackState,
  permissions: PullRequestPermissions,
) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const { stack, refresh } = state;
  const visible =
    stack !== null &&
    state.supportsStackActions &&
    pr?.viewerPermissions.stackRebase === true &&
    permissions.canWrite;
  const enabled = visible && state.isFresh && !busy && pullRequestStackRebaseScope(stack).canRebase;
  const provider = pr?.provider;
  const run = useCallback(async () => {
    if (stack === null || !enabled || pending.current) return;
    const { top, layers, heads } = pullRequestStackRebaseScope(stack);
    if (!top?.headSha) return;
    pending.current = true;
    const { title, description } = pullRequestStackRebaseConfirmation(
      {
        count: layers.length,
        base: stack.base,
        term: changeRequestTermKind(changeRequestTerm(provider)),
      },
      mNow,
    );
    const confirmed = await confirmAction({
      title,
      message: [
        description,
        layers.map((layer) => `#${layer.number} ${layer.title ?? layer.headBranch}`).join("\n"),
      ].join("\n\n"),
      actionTitle: mNow(msg("Rebase stack")),
    });
    if (!confirmed) {
      pending.current = false;
      return;
    }
    setBusy(true);
    const target = pullRequestTarget(params);
    const result = await runAtomCommand(
      appAtomRegistry,
      pullRequests.runAction,
      {
        ...target,
        input: {
          ...target.input,
          number: top.number,
          stackNumber: stack.number,
          expectedStackHeads: heads,
          action: "update-branch",
          updateMethod: "rebase",
        },
      },
      { reportFailure: false },
    );
    pending.current = false;
    setBusy(false);
    // A rebase that stops part way has already moved the layers below.
    refreshPullRequest(params);
    refresh();
    if (result._tag === "Success") {
      showBriefToast(mNow(msg("Stack rebased")));
      return;
    }
    void showAlert(
      mNow(msg("Could not rebase the stack")),
      readableFailure(
        isAtomCommandInterrupted(result) ? undefined : squashAtomCommandFailure(result),
        mNow(
          msg(
            "The host refused the rebase. A rebase stops at the first commit that does not apply cleanly.",
          ),
        ),
      ),
    );
  }, [enabled, params, provider, refresh, stack]);
  return useMemo(() => ({ visible, enabled, busy, run }), [busy, enabled, run, visible]);
}

export type PullRequestStackRebase = ReturnType<typeof usePullRequestStackRebase>;

/** apps/mobile's pullRequestStackMerge. */
export function pullRequestStackMerge(
  stack: PullRequestStack,
  number: number,
  provider: string | undefined,
  resolve: MessageResolver,
) {
  const term = changeRequestTermKind(changeRequestTerm(provider));
  const { blocker, ...scope } = pullRequestStackMergeScope(stack, number);
  const reason =
    blocker === "not-in-stack"
      ? resolve(
          msg`This ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} is no longer in the stack. Refresh it.`,
        )
      : blocker === "no-open-layers"
        ? resolve(
            msg`There are no open layers to merge through this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}.`,
          )
        : blocker === "closed-layers"
          ? resolve(msg("Reopen the closed layers before merging this stack."))
          : blocker === "draft-layers"
            ? resolve(msg("Mark every layer being merged ready for review."))
            : blocker === "missing-revisions"
              ? resolve(msg("Refresh the stack to load its latest revisions before merging."))
              : null;
  return { ...scope, reason };
}
