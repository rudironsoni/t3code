import { useAtomRefresh } from "@effect/atom-react";
import { readableFailure } from "@t3tools/client-runtime/pull-request-action-copy";
import {
  pullRequestStackRebaseConfirmation,
  pullRequestStackRebaseScope,
} from "@t3tools/client-runtime/pull-request-stack";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { composerPullRequests } from "../../state/pull-requests";
import { useAtomCommand } from "../../state/use-atom-command";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { usePullRequestPermissions } from "./usePullRequestPermissions";
import type { PullRequestStackState } from "./usePullRequestStack";

/** Rebases every open layer of the stack on the host, once the reader confirms. */
export function usePullRequestStackRebase(
  params: PullRequestParams,
  pr: PullRequestDetail | null,
  state: PullRequestStackState,
) {
  const gt = useGT();
  const m = useMessages();
  const target = pullRequestTarget(params);
  const permissions = usePullRequestPermissions(params, pr);
  const runAction = useAtomCommand(composerPullRequests.runAction, { reportFailure: false });
  const refreshDetail = useAtomRefresh(composerPullRequests.detail(target));
  const refreshActivity = useAtomRefresh(composerPullRequests.activity(target));
  // Held from the tap on, so a second one can neither ask nor rebase again.
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const { stack } = state;
  const visible =
    stack !== null &&
    state.supportsStackActions &&
    pr?.viewerPermissions.stackRebase === true &&
    permissions.canWrite;
  const scope = stack ? pullRequestStackRebaseScope(stack) : null;
  const enabled = visible && state.isFresh && !busy && scope?.canRebase === true;

  const rebase = async () => {
    if (!stack || !scope?.top?.headSha) return;
    setBusy(true);
    const result = await runAction({
      ...target,
      input: {
        ...target.input,
        number: scope.top.number,
        stackNumber: stack.number,
        expectedStackHeads: scope.heads,
        action: "update-branch",
        updateMethod: "rebase",
      },
    });
    pending.current = false;
    setBusy(false);
    // A rebase that stops part way has already moved the layers below.
    refreshDetail();
    refreshActivity();
    state.refresh();
    if (result._tag === "Failure")
      Dialog.alert(
        gt`Could not rebase the stack`,
        readableFailure(
          isAtomCommandInterrupted(result) ? undefined : squashAtomCommandFailure(result),
          gt`The host refused the rebase. A rebase stops at the first commit that does not apply cleanly.`,
        ),
      );
    else Dialog.alert(gt`Stack rebased`);
  };
  const confirm = () => {
    if (!stack || !scope?.top?.headSha || !enabled || pending.current) return;
    pending.current = true;
    const { title, description } = pullRequestStackRebaseConfirmation(
      {
        count: scope.layers.length,
        base: stack.base,
        term: changeRequestTermKind(sourceControlClients.get(pr?.provider).changeRequest),
      },
      m,
    );
    const layers = scope.layers.map(
      (layer) => `#${layer.number} ${layer.title ?? layer.headBranch}`,
    );
    void Dialog.confirm({
      title,
      message: `${description}\n\n${layers.join("\n")}`,
      confirmText: gt`Rebase stack`,
      onCancel: () => {
        pending.current = false;
      },
      onConfirm: () => void rebase(),
    });
  };
  return { visible, enabled, busy, confirm };
}
