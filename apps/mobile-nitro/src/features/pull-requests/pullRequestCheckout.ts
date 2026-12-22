import {
  checkoutFailureDescription,
  offHeadPullRequestCheckoutToast,
} from "@t3tools/client-runtime/pull-request-action-copy";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { fileBasename } from "@t3tools/shared/path";
import { msg, select } from "gt-i18n";
import { useRef, useState } from "react";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";

import { m as mNow } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { beginNewChat, updateNewChat } from "../../state/newChat.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { gitEnvironment } from "../../state/vcs.ts";
import { confirmAction, showAlert } from "../../ui/uikit.ts";
import { usePullRequestActingEnvironment } from "./pullRequestActingEnvironment.ts";
import { showBriefToast } from "./pullRequestAgent.ts";
import { changeRequestTermKind } from "./pullRequestActions.ts";
import type { PullRequestParams } from "./pullRequestDiff.ts";
import { usePullRequestConnected } from "./pullRequestPermissions.ts";

/** The command that checks the pull request out in a terminal; null when its host has none. */
export function pullRequestCheckoutCommand(pr: PullRequestDetail): string | null {
  return sourceControlClients.get(pr.provider).checkoutCommand({
    number: pr.number,
    headBranch: pr.headBranch,
    headRepositoryNameWithOwner: pr.headRepositoryNameWithOwner,
    repositoryUrl: sourceControlClients.parseChangeRequestUrl(pr.url)?.link.repositoryUrl ?? null,
  });
}

/** Switches the project's own folder, on the acting environment, to the pull request's branch. */
export function usePullRequestCheckout(params: PullRequestParams, pr: PullRequestDetail | null) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const { acting } = usePullRequestActingEnvironment(params);
  const { environmentId, projectId, workspaceRoot, elsewhere } = acting;
  const connected = usePullRequestConnected(environmentId);
  const canCheckout = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const available = pr !== null && connected && canCheckout && workspaceRoot !== null;

  const checkOut = async () => {
    if (pr === null || !available || workspaceRoot === null || pending.current) return;
    pending.current = true;
    const confirmed = await confirmAction({
      title: elsewhere
        ? mNow(msg`Check out on ${{ environment: elsewhere }}?`)
        : mNow(msg("Check out in this repository?")),
      message: elsewhere
        ? mNow(msg`Switches the branch in the ${{ folder: fileBasename(workspaceRoot) }} folder.`)
        : mNow(msg("Switches the branch you are working in.")),
      actionTitle: mNow(msg({ context: "git action" })`Check out`),
    });
    if (!confirmed) {
      pending.current = false;
      return;
    }
    setBusy(true);
    const result = await runAtomCommand(
      appAtomRegistry,
      gitEnvironment.preparePullRequestThread,
      { environmentId, input: { cwd: workspaceRoot, reference: pr.url, mode: "local" } },
      { reportFailure: false },
    );
    pending.current = false;
    setBusy(false);
    const terminology = sourceControlClients.get(pr.provider).changeRequest;
    if (result._tag !== "Success") {
      void showAlert(
        mNow(
          msg`Could not prepare the ${select({ term: changeRequestTermKind(terminology.singular) }, { mr: "merge request", cr: "change request", other: "pull request" })} checkout`,
        ),
        checkoutFailureDescription(
          isAtomCommandInterrupted(result) ? undefined : squashAtomCommandFailure(result),
          mNow,
        ),
      );
      return;
    }
    if (!result.value.isOnPullRequestHead) {
      const { title, description } = offHeadPullRequestCheckoutToast(terminology, mNow);
      void showAlert(title, description);
      return;
    }
    showBriefToast(mNow(msg("Checked out here")), {
      title: mNow(msg("New thread")),
      onPress: () => {
        beginNewChat();
        updateNewChat({
          environmentId,
          projectId,
          workspaceMode: "local",
          baseBranch: null,
          repositories: null,
        });
        navigation.push("NewChat");
      },
    });
  };

  return { available, busy, checkOut };
}
