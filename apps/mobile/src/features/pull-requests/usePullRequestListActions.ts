import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import * as Dialog from "../../components/ui/Dialog";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  executeAtomQuery,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestAction } from "@t3tools/contracts/pullRequest";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages, select as gtSelect } from "gt-react-native";
import { use, useMemo, useRef, useState } from "react";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import type { MenuProps } from "../../components/ui/Menu.types";
import { composerPullRequests } from "../../state/pull-requests";
import { useAtomCommand } from "../../state/use-atom-command";
import { canPerformPullRequestAction } from "@t3tools/client-runtime/pull-request-actions";
import {
  mergeHeadPin,
  pullRequestActionFailureHints,
  readableFailure,
} from "@t3tools/client-runtime/pull-request-action-copy";
import type { PullRequestListAnsweredHead } from "@t3tools/client-runtime/pull-request-list";
import {
  closePullRequestBatch,
  confirmedPullRequestMergeMethod,
  pullRequestMergePrompt,
  pullRequestRowActions,
  pullRequestStackMergeHint,
} from "@t3tools/client-runtime/pull-request-list-actions";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { mobilePreferencesAtom } from "../../state/preferences";
import { serverEnvironment } from "../../state/server";
import {
  MERGE_METHODS,
  mergeUnavailableReason,
  openOnProviderLabel,
  PR_ACTION_ICONS,
  pullRequestActionLabel,
  resolveMergeMethod,
} from "./pullRequestActions";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { scopedPullRequestListKey, type EnvironmentPullRequestListEntry } from "./pullRequestList";
import { copyPullRequestLink, sharePullRequestLink } from "./pullRequestLink";
import { pullRequestTarget } from "./usePullRequestDiff";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { useOpenWorkspaceDetail } from "../layout/useOpenWorkspaceDetail";

// Keyed by the ids' text: the caller rebuilds the id array on every environment update, and a new
// atom per array hands back a new Set, re-rendering the whole list.
const writableEnvironmentsAtom = Atom.family((key: string) => {
  const ids: readonly EnvironmentId[] = JSON.parse(key);
  return Atom.make(
    (get) => new Set(ids.filter((id) => get(composerPullRequests.runAction.permissionAtom(id)))),
  );
});

export function usePullRequestListActions(
  environmentIds: readonly EnvironmentId[],
  answeredHeads: readonly PullRequestListAnsweredHead[],
  onChanged: (
    entry: EnvironmentPullRequestListEntry,
    patch: Partial<EnvironmentPullRequestListEntry>,
  ) => void,
) {
  const registry = use(RegistryContext);
  const gt = useGT();
  const m = useMessages();
  const selectDetail = useSelectWorkspaceDetail();
  const openDetail = useOpenWorkspaceDetail();
  const writableEnvironments = useAtomValue(
    writableEnvironmentsAtom(JSON.stringify(environmentIds)),
  );
  const rowActions = useMemo(() => pullRequestRowActions(answeredHeads), [answeredHeads]);
  const run = useAtomCommand(composerPullRequests.runAction, { reportFailure: false });
  const pending = useRef(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const params = (entry: EnvironmentPullRequestListEntry) => ({
    environmentId: String(entry.environmentId),
    projectId: String(entry.projectId),
    host: entry.host,
    repository: entry.repository,
    number: entry.number,
    initialSummary: entry,
  });
  /** Runs one row's work at a time, and shows why it failed under `failureTitle`. */
  const exclusively = async (
    entry: EnvironmentPullRequestListEntry,
    failureTitle: string,
    work: () => Promise<void>,
  ) => {
    if (pending.current) {
      Dialog.alert(failureTitle, gt`Another change is still running. Try again shortly.`);
      return;
    }
    pending.current = true;
    setBusyKey(scopedPullRequestListKey(entry));
    const result = await settlePromise(work);
    pending.current = false;
    setBusyKey(null);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        failureTitle,
        cause instanceof Error ? (errorDisplayMessage(cause, m) ?? cause.message) : gt`Try again.`,
      );
    }
  };
  // List rows do not subscribe to expensive detail reads.
  const readDetail = async (entry: EnvironmentPullRequestListEntry) => {
    const response = await executeAtomQuery(
      registry,
      composerPullRequests.detail(pullRequestTarget(params(entry))),
      { refresh: true, reportFailure: false },
    );
    if (response._tag === "Failure") throw squashAtomCommandFailure(response);
    return response.value;
  };
  const unavailable = (entry: EnvironmentPullRequestListEntry) =>
    new Error(
      gt`This action isn't available for this ${gtSelect(
        {
          term: changeRequestTermKind(sourceControlClients.get(entry.provider).changeRequest),
        },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )}.`,
    );
  const perform = (
    entry: EnvironmentPullRequestListEntry,
    action: Exclude<PullRequestAction, "merge"> | "request-review",
  ) => {
    const { environmentId } = entry;
    const terminology = sourceControlClients.get(entry.provider).changeRequest;
    const failureTitle = gt`Couldn't update this ${gtSelect(
      { term: changeRequestTermKind(terminology) },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )}`;
    return exclusively(entry, failureTitle, async () => {
      const target = pullRequestTarget(params(entry));
      const pr = await readDetail(entry);
      if (action === "request-review") {
        if (
          !registry.get(composerPullRequests.requestReviewers.permissionAtom(environmentId)) ||
          pr.state !== "open" ||
          !pr.capabilities.reviewers.request ||
          !pr.viewerPermissions.requestReviewers
        )
          throw new Error(
            gt`Review requests aren't available for this ${gtSelect(
              { term: changeRequestTermKind(terminology) },
              {
                mr: "merge request",
                cr: "change request",
                other: "pull request",
              },
            )}.`,
          );
        openDetail(
          { name: "PullRequest", params: params(entry) },
          { name: "PullRequestReviewers", params: params(entry) },
        );
        return;
      }
      if (
        !registry.get(composerPullRequests.runAction.permissionAtom(environmentId)) ||
        !canPerformPullRequestAction(pr, action)
      )
        throw unavailable(entry);
      const result = await run({ ...target, input: { ...target.input, action } });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
      if (result.value !== undefined) return;
      onChanged(
        entry,
        action === "close"
          ? { state: "closed" }
          : action === "reopen"
            ? { state: "open" }
            : { isDraft: action === "draft" },
      );
    });
  };
  const merge = (entry: EnvironmentPullRequestListEntry) => {
    const { environmentId } = entry;
    const terminology = sourceControlClients.get(entry.provider).changeRequest;
    const term = changeRequestTermKind(terminology);
    const failureTitle = gt`Couldn't complete the merge action`;
    return exclusively(entry, failureTitle, async () => {
      const pr = await readDetail(entry);
      const canWrite = registry.get(composerPullRequests.runAction.permissionAtom(environmentId));
      const reason = mergeUnavailableReason(pr, canWrite, terminology, m);
      if (reason) throw new Error(reason);
      const settings = registry.get(serverEnvironment.configValueAtom(environmentId))?.settings;
      const preferences = registry.get(mobilePreferencesAtom);
      const method = resolveMergeMethod(
        pr,
        null,
        settings
          ? resolveProjectSettings(settings, entry.projectId).settings.pullRequestMergeMethod
          : null,
        AsyncResult.isSuccess(preferences) ? preferences.value.pullRequestMergeMethod : undefined,
      );
      if (!method || pr.mergeQueue) throw unavailable(entry);
      const prompt = pullRequestMergePrompt(pr, method, term, m);
      void Dialog.confirm({
        ...prompt,
        confirmText: m(MERGE_METHODS[method].title),
        onConfirm: () =>
          void exclusively(entry, failureTitle, async () => {
            const target = pullRequestTarget(params(entry));
            const result = await run({
              ...target,
              input: {
                ...target.input,
                action: "merge",
                ...mergeHeadPin("merge", pr.headSha),
                resolveMergeMethod: confirmedPullRequestMergeMethod(method, term, m),
              },
            });
            if (result._tag === "Failure") throw squashAtomCommandFailure(result);
            // A host may queue the merge, so an answer without the new state only refreshes.
            if (result.value === undefined) onChanged(entry, {});
          }),
      });
    });
  };
  /** Whether this row can join a batch close. */
  const isClosable = (entry: EnvironmentPullRequestListEntry) =>
    writableEnvironments.has(entry.environmentId) && rowActions(entry).includes("close");
  const closeAll = async (entries: readonly EnvironmentPullRequestListEntry[]) => {
    const { closed, failure } = await closePullRequestBatch(
      entries,
      async (entry) => {
        const target = pullRequestTarget(params(entry));
        const result = await run({ ...target, input: { ...target.input, action: "close" } });
        if (result._tag === "Failure") {
          const term = changeRequestTermKind(
            sourceControlClients.get(entry.provider).changeRequest,
          );
          return readableFailure(
            squashAtomCommandFailure(result),
            pullRequestActionFailureHints(term, m).close,
          );
        }
        if (result.value === undefined) onChanged(entry, { state: "closed" });
        return null;
      },
      m,
    );
    if (failure) Dialog.alert(failure.title, failure.message);
    return closed;
  };
  const select = (entry: EnvironmentPullRequestListEntry, action: string) => {
    if (action === "open") {
      selectDetail({ name: "PullRequest", params: params(entry) });
      return;
    }
    if (action === "request-review") {
      void perform(entry, action);
      return;
    }
    if (action === "copy") {
      copyPullRequestLink(entry);
      return;
    }
    if (action === "provider") {
      void tryOpenExternalUrl(entry.url, "pull-request");
      return;
    }
    if (action === "share") {
      sharePullRequestLink(entry);
      return;
    }
    if (action === "merge") {
      void merge(entry);
      return;
    }
    const supported = (["close", "reopen", "ready", "draft"] as const).find(
      (value) => value === action,
    );
    if (!supported) return;
    const label = pullRequestActionLabel(
      supported,
      sourceControlClients.get(entry.provider).changeRequest,
      m,
    );
    Dialog.alert(gt`${{ action: label }}?`, `#${entry.number} · ${entry.title}`, [
      { text: gt`Cancel`, style: "cancel" },
      {
        text: label,
        style: supported === "close" ? "destructive" : "default",
        onPress: () => void perform(entry, supported),
      },
    ]);
  };
  const actions = (entry: EnvironmentPullRequestListEntry): MenuProps["actions"] => {
    const terminology = sourceControlClients.get(entry.provider).changeRequest;
    return [
      {
        id: "open",
        title: gt`Open ${gtSelect(
          { term: changeRequestTermKind(terminology) },
          {
            mr: "merge request",
            cr: "change request",
            other: "pull request",
          },
        )}`,
        image: "arrow.up.right",
      },
      ...(writableEnvironments.has(entry.environmentId) && entry.state === "open"
        ? [
            {
              id: "request-review",
              title: gt`Request review`,
              image: "person.badge.plus",
            },
            {
              id: entry.isDraft ? "ready" : "draft",
              title: entry.isDraft ? gt`Mark ready for review` : gt`Convert to draft`,
              image: "pencil",
            },
            ...(rowActions(entry).includes("merge")
              ? [
                  {
                    id: "merge",
                    title: pullRequestActionLabel("merge", terminology, m),
                    image: PR_ACTION_ICONS.merge,
                    ...(entry.stack
                      ? {
                          subtitle: pullRequestStackMergeHint(
                            changeRequestTermKind(terminology),
                            m,
                          ),
                          attributes: { disabled: true },
                        }
                      : {}),
                  },
                ]
              : []),
            {
              id: "close",
              title: pullRequestActionLabel("close", terminology, m),
              image: "xmark",
              attributes: { destructive: true },
            },
          ]
        : writableEnvironments.has(entry.environmentId) && entry.state === "closed"
          ? [
              {
                id: "reopen",
                title: pullRequestActionLabel("reopen", terminology, m),
                image: "arrow.clockwise",
              },
            ]
          : []),
      ...(isClosable(entry)
        ? [
            {
              id: "select",
              title: gt({ context: "verb, enters multi-select mode for pull requests" })`Select`,
              image: "checkmark.circle",
            },
          ]
        : []),
      {
        id: "share",
        title: gt`Share…`,
        image: "square.and.arrow.up",
      },
      { id: "copy", title: gt`Copy link`, image: "link" },
      {
        id: "provider",
        title: openOnProviderLabel(entry.provider, m),
        image: "safari",
      },
    ];
  };
  return { actions, select, busyKey, isClosable, closeAll };
}
