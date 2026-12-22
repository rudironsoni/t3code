import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation, useRoute } from "@react-navigation/native";
import {
  checkoutFailureDescription,
  offHeadPullRequestCheckoutToast,
} from "@t3tools/client-runtime/pull-request-action-copy";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
} from "@t3tools/contracts/auth";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { fileBasename } from "@t3tools/shared/path";
import { select, useGT, useMessages } from "gt-react-native";
import { use, useRef, useState } from "react";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { gitEnvironment } from "../../state/git";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  createNewTaskDraft,
  updateComposerDraftSettings,
  waitForComposerDraftsLoaded,
} from "../../state/use-composer-drafts";
import { PullRequestPaneContext } from "./pullRequestPaneContext";
import type { usePullRequestActingEnvironment } from "./usePullRequestActingEnvironment";
import { usePullRequestConnected } from "./usePullRequestConnected";

type Acting = ReturnType<typeof usePullRequestActingEnvironment>["acting"];

/** Puts the change request's branch in the project's own folder, with a new thread on it. */
export function usePullRequestCheckout(acting: Acting, pr: PullRequestDetail | null) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const route = useRoute();
  const pane = use(PullRequestPaneContext);
  const connected = usePullRequestConnected(acting.environmentId);
  const canPrepare = useAtomValue(
    gitEnvironment.preparePullRequestThread.permissionAtom(acting.environmentId),
  );
  const canWrite = useEnvironmentScope(acting.environmentId, AuthSourceControlWriteScope);
  const canOperate = useEnvironmentScope(acting.environmentId, AuthOrchestrationOperateScope);
  const prepare = useAtomCommand(gitEnvironment.preparePullRequestThread, { reportFailure: false });
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const terminology = sourceControlClients.get(pr?.provider).changeRequest;
  const term = changeRequestTermKind(terminology);
  const cwd = acting.workspaceRoot;
  const allowed = connected && canPrepare && canWrite && canOperate && cwd !== null;

  const checkOut = async () => {
    if (!pr || !allowed) return;
    setBusy(true);
    const result = await prepare({
      environmentId: acting.environmentId,
      input: { cwd, reference: pr.url, mode: "local" },
    });
    running.current = false;
    setBusy(false);
    if (result._tag === "Failure") {
      Dialog.alert(
        gt`Could not prepare the ${select(
          { term },
          { mr: "merge request", cr: "change request", other: "pull request" },
        )} checkout`,
        checkoutFailureDescription(
          isAtomCommandInterrupted(result) ? undefined : squashAtomCommandFailure(result),
          m,
        ),
      );
      return;
    }
    const { branch, isOnPullRequestHead } = result.value;
    // The reader may have moved on while the branch was fetched; a thread must not cover that.
    // isFocused() also asks the iOS synthetic workspace parent, whose focus differs.
    const state = navigation.getState();
    // The panel's stack only knows its own screens, so the panel answers for the host's.
    const stay = state?.routes[state.index]?.key !== route.key || pane?.isShown() === false;
    if (!stay) {
      await waitForComposerDraftsLoaded();
      const draftId = createNewTaskDraft({
        environmentId: acting.environmentId,
        projectId: acting.projectId,
      });
      updateComposerDraftSettings(draftId, {
        workspaceSelection: { mode: "local", branch, worktreePath: null, startFromOrigin: false },
      });
      navigation.dispatch(StackActions.push("Thread", { draft: { draftId, title: pr.title } }));
    }
    if (!isOnPullRequestHead) {
      const warning = offHeadPullRequestCheckoutToast(terminology, m);
      Dialog.alert(warning.title, warning.description);
    } else if (stay) Dialog.alert(gt`Checked out here`, branch);
  };

  const confirmCheckOut = () => {
    if (running.current) return;
    // Held from the tap on, so a second one can neither ask nor check out again.
    running.current = true;
    void Dialog.confirm({
      title: acting.elsewhere
        ? gt`Check out on ${{ environment: acting.elsewhere }}?`
        : gt`Check out in this repository?`,
      message:
        acting.elsewhere && cwd
          ? gt`Switches the branch in the ${{ folder: fileBasename(cwd) }} folder.`
          : gt`Switches the branch you are working in.`,
      confirmText: gt`Check out`,
      onCancel: () => {
        running.current = false;
      },
      onConfirm: () => void checkOut(),
    });
  };

  const command = pr
    ? sourceControlClients.get(pr.provider).checkoutCommand({
        number: pr.number,
        headBranch: pr.headBranch,
        headRepositoryNameWithOwner: pr.headRepositoryNameWithOwner,
        repositoryUrl:
          sourceControlClients.parseChangeRequestUrl(pr.url)?.link.repositoryUrl ?? null,
      })
    : null;
  const items: AppBarMenuItem[] = [
    ...(pr && allowed
      ? [
          {
            id: "checkout-here",
            title: busy ? gt`Checking out...` : gt`In this repository`,
            subtitle: gt`Switches the branch you are working in.`,
            icon: "folder",
            disabled: busy,
            onPress: confirmCheckOut,
          },
        ]
      : []),
    ...(command
      ? [
          {
            id: "copy-checkout-command",
            title: gt`Copy checkout command`,
            icon: "terminal",
            onPress: () => copyTextWithHaptic(command, { target: "checkout command" }),
          },
        ]
      : []),
  ];
  return {
    items,
    busyMessage: busy
      ? gt`Preparing the ${select(
          { term },
          { mr: "merge request", cr: "change request", other: "pull request" },
        )} checkout...`
      : null,
  };
}
