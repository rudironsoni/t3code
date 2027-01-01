import { useAtomCommand } from "~/state/use-atom-command";
import { type EnvironmentPullRequestEntry } from "@t3tools/client-runtime/pull-request-list-merge";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  PullRequestAction,
  PullRequestDetail,
  PullRequestMergeMethod,
  PullRequestRef,
  PullRequestSummary,
} from "@t3tools/contracts/pullRequest";
import { useMessages, msg, select } from "gt-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  sourceControlClients,
  type ChangeRequestTerminology,
} from "@t3tools/client-runtime/source-control-clients";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useClientSettings, useEnvironmentSettings } from "~/hooks/useSettings";
import {
  deriveLogicalProjectKeyFromSettings,
  derivePhysicalProjectKey,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { buildPhysicalToLogicalProjectKeyMap } from "~/sidebarProjectGrouping";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { usePreparePullRequestThreadAction } from "~/state/sourceControlActions";
import { trackPendingDraftCheckout } from "~/lib/draftWorkspaceDefaults";
import type { ReviewCommentContext } from "~/reviewCommentContext";
import { pullRequestEnvironment } from "~/state/pullRequests";

import {
  pullRequestActionFailureHints,
  pullRequestActionFailureLabels,
  pullRequestActionSuccessLabels,
  pullRequestCloseBatchTitle,
} from "@t3tools/client-runtime/pull-request-action-copy";

import { toastManager } from "../ui/toast";
import { offHeadPullRequestCheckoutToast } from "./pullRequestCheckoutToast";
import {
  checkoutFailureDescription,
  appendHandoff,
  mergeHeadPin,
  readableFailure,
} from "./pullRequestDetail.logic";
import { pullRequestEntryKey } from "./pullRequestList.logic";

import { changeRequestTermKind } from "./changeRequestTerm";

export function usePullRequestDefaultMergeMethodResolver(
  environmentId: EnvironmentId,
  projectId: ProjectId | null,
) {
  const projectDefault = useEnvironmentSettings(
    environmentId,
    (settings) => resolveProjectSettings(settings, projectId).settings.pullRequestMergeMethod,
  );
  const legacyOverrides = useClientSettings((settings) => settings.pullRequestMergeMethodOverrides);
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  return () => {
    if (projectDefault != null) return projectDefault;
    if (Object.keys(legacyOverrides).length === 0) return undefined;
    const project = projects.find(
      (candidate) => candidate.environmentId === environmentId && candidate.id === projectId,
    );
    if (!project) return undefined;
    const key =
      buildPhysicalToLogicalProjectKeyMap({
        projects,
        settings: grouping,
        primaryEnvironmentId,
      }).get(derivePhysicalProjectKey(project)) ??
      deriveLogicalProjectKeyFromSettings(project, grouping);
    return legacyOverrides[key];
  };
}

export function usePullRequestActionRunner({
  environmentId,
  reference,
  headSha,
  terminology,
  onSuccess,
  onFailure,
  resolveMergeMethod,
}: {
  environmentId: EnvironmentId;
  reference: PullRequestRef | null;
  /** The head on screen, which a merge is pinned to. */
  headSha?: string | undefined;
  onFailure?: (action: PullRequestAction) => void;
  terminology: ChangeRequestTerminology;
  onSuccess?: (action: PullRequestAction, reply: PullRequestSummary | undefined) => void;
  /** Resolve repository settings on click to avoid per-row reads. */
  resolveMergeMethod?: (detail: PullRequestDetail) => PullRequestMergeMethod;
}) {
  const m = useMessages();
  const runAction = useAtomCommand(pullRequestEnvironment.runAction, {
    reportFailure: false,
  });
  const pendingRef = useRef(new Map<string, PullRequestAction>());
  const [pendingActions, setPendingActions] = useState<ReadonlyMap<string, PullRequestAction>>(
    () => new Map(),
  );
  const actionKey =
    reference === null
      ? null
      : JSON.stringify([
          environmentId,
          reference.projectId,
          reference.host ?? null,
          reference.repository,
          reference.number,
        ]);
  const pendingAction = actionKey === null ? null : (pendingActions.get(actionKey) ?? null);
  const actionPending = pendingAction !== null;

  const perform = async (action: PullRequestAction, method?: PullRequestMergeMethod) => {
    if (actionKey === null || reference === null || pendingRef.current.has(actionKey)) return;
    pendingRef.current.set(actionKey, action);
    setPendingActions(new Map(pendingRef.current));
    const result = await runAction({
      environmentId,
      input: {
        ...reference,
        action,
        ...mergeHeadPin(action, headSha),
        ...(method ? { mergeMethod: method } : resolveMergeMethod ? { resolveMergeMethod } : {}),
      },
    });
    pendingRef.current.delete(actionKey);
    setPendingActions(new Map(pendingRef.current));
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: pullRequestActionFailureLabels(changeRequestTermKind(terminology), m)[action],
        description: readableFailure(
          squashAtomCommandFailure(result),
          pullRequestActionFailureHints(changeRequestTermKind(terminology), m)[action],
        ),
      });
      onFailure?.(action);
      return;
    }
    toastManager.add({
      type: "success",
      title: pullRequestActionSuccessLabels(changeRequestTermKind(terminology), m)[action],
    });
    onSuccess?.(action, result.value);
  };

  return { actionKey, actionPending, pendingAction, perform };
}

export function usePullRequestCloseBatch(
  onClosed: (entry: EnvironmentPullRequestEntry, reply: PullRequestSummary | undefined) => void,
) {
  const m = useMessages();
  const runAction = useAtomCommand(pullRequestEnvironment.runAction, { reportFailure: false });
  const pending = useRef(new Set<string>());
  const [closingKeys, setClosingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const close = async (entries: readonly EnvironmentPullRequestEntry[]) => {
    const batch = entries.filter((entry) => {
      const key = pullRequestEntryKey(entry);
      if (entry.state !== "open" || pending.current.has(key)) return false;
      pending.current.add(key);
      return true;
    });
    if (batch.length === 0) return;
    setClosingKeys(new Set(pending.current));
    const failures: string[] = [];
    const outcomes = await Promise.all(
      batch.map(async (entry) => {
        const result = await runAction({
          environmentId: entry.environmentId,
          input: {
            projectId: entry.projectId,
            host: entry.host,
            repository: entry.repository,
            number: entry.number,
            action: "close",
          },
        });
        pending.current.delete(pullRequestEntryKey(entry));
        setClosingKeys(new Set(pending.current));
        if (result._tag === "Failure") {
          failures.push(
            `#${entry.number}: ${readableFailure(squashAtomCommandFailure(result), pullRequestActionFailureHints(changeRequestTermKind(sourceControlClients.get(entry.provider).changeRequest), m).close)}`,
          );
          return;
        }
        onClosed(entry, result.value);
        return true;
      }),
    );
    const closed = outcomes.filter(Boolean).length;
    toastManager.add({
      type: failures.length > 0 ? "error" : "success",
      title: pullRequestCloseBatchTitle(closed, batch.length, m),
      ...(failures.length > 0 ? { description: failures.slice(0, 3).join("\n") } : {}),
    });
  };
  return { close, closingKeys };
}

export interface PullRequestThreadTask {
  prompt: string;
  reviewComments?: ReadonlyArray<ReviewCommentContext>;
}

export function writeHandoffToComposer(
  target: ScopedThreadRef | DraftId,
  task: PullRequestThreadTask,
) {
  const store = useComposerDraftStore.getState();
  const draft = store.getComposerDraft(target);
  const next = appendHandoff(
    { prompt: draft?.prompt ?? "", reviewComments: draft?.reviewComments ?? [] },
    task,
  );
  store.setPrompt(target, next.prompt);
  store.setReviewComments(target, next.reviewComments);
}

type PreparedCheckout = Awaited<
  ReturnType<ReturnType<typeof usePreparePullRequestThreadAction>["run"]>
>;
type DraftCheckoutResult = PreparedCheckout | { readonly _tag: "Cancelled" };

/**
 * Moves the draft opened for a checkout onto it once it is ready, keeping whatever the user
 * typed meanwhile. A send from that draft waits for this so it starts in the checkout.
 */
export function prepareDraftCheckout(
  draftId: DraftId,
  projectRef: ScopedProjectRef,
  mode: "local" | "worktree",
  checkout: Promise<PreparedCheckout>,
  signal?: AbortSignal,
): Promise<DraftCheckoutResult> {
  const { promise: result, resolve, reject } = Promise.withResolvers<DraftCheckoutResult>();
  const onAbort = () => resolve({ _tag: "Cancelled" });
  // A local checkout keeps moving the project's own ref, so its draft waits for it even when dismissed.
  if (mode === "worktree") signal?.addEventListener("abort", onAbort, { once: true });
  checkout
    .then(
      (prepared) => {
        signal?.removeEventListener("abort", onAbort);
        if (!isCurrent() || signal?.aborted) return resolve({ _tag: "Cancelled" });
        if (prepared._tag === "Failure") return resolve(prepared);
        const { branch, worktreePath, pullRequest } = prepared.value;
        // A waiting send resumes right after this and must render the checkout first.
        flushSync(() =>
          useComposerDraftStore.getState().setDraftThreadContext(draftId, {
            branch,
            worktreePath,
            envMode: worktreePath === null ? "local" : "worktree",
            workspaceExplicit: true,
            // The draft carries the pull request until its first send makes it a thread, which links it.
            checkoutPullRequest: { url: pullRequest.url, branch },
          }),
        );
        resolve(prepared);
      },
      (error) => {
        signal?.removeEventListener("abort", onAbort);
        if (!isCurrent() || signal?.aborted) return resolve({ _tag: "Cancelled" });
        reject(error);
      },
    )
    .catch(reject);
  const isCurrent = trackPendingDraftCheckout(
    draftId,
    projectRef,
    result.then((prepared) => prepared._tag === "Success"),
  );
  return result;
}

export type PullRequestHandoffDetail = Pick<
  PullRequestDetail,
  "projectId" | "workspaceRoot" | "url"
>;

export function usePullRequestHandoffs({
  environmentId,
  detail,
}: {
  environmentId: EnvironmentId;
  detail: PullRequestHandoffDetail | null;
}) {
  const m = useMessages();
  const newThread = useNewThreadHandler();
  const prepareThread = usePreparePullRequestThreadAction({
    environmentId,
    cwd: detail?.workspaceRoot ?? null,
  });
  // Serialize all handoffs because they check out the same pull request.
  const [handoff, setHandoff] = useState<string | null>(null);
  // Prompt links hand over a URL alone, so the URL is what names the host.
  const terminology = (
    (detail && sourceControlClients.findByChangeRequestUrl(detail.url)) ||
    sourceControlClients.get(undefined)
  ).changeRequest;

  const startHandoff = async (
    kind: string,
    task: PullRequestThreadTask | null,
    mode: "worktree" | "local" = "worktree",
  ) => {
    if (!detail || handoff !== null) return;
    setHandoff(kind);
    // Dismissing the loading toast cancels the handoff before it touches a draft.
    const cancel = new AbortController();
    // Explicit timeouts survive toast updates and would pin the result after loading.
    const toastId = toastManager.add({
      type: "loading",
      title: m(
        msg`Preparing the ${select(
          { term: changeRequestTermKind(terminology) },
          {
            mr: "merge request",
            cr: "change request",
            other: "pull request",
          },
        )} checkout...`,
      ),
      onClose: () => {
        cancel.abort();
      },
    });
    const projectRef = scopeProjectRef(environmentId, detail.projectId);
    // Checkout setup requires the thread to exist first.
    const opened = await newThread(projectRef, { environmentSelection: "manual" }).then(
      (session) => session,
      () => null,
    );
    if (cancel.signal.aborted) {
      setHandoff(null);
      return;
    }
    if (opened === null) {
      setHandoff(null);
      toastManager.update(toastId, {
        type: "error",
        title: m(msg("Could not open a thread for the checkout")),
        description: m(msg("Try again from the project, or open a thread first.")),
      });
      return "failed";
    }
    const checkout = prepareThread.run({
      reference: detail.url,
      mode,
      threadId: opened.threadId,
    });
    const prepared = await prepareDraftCheckout(
      opened.draftId,
      projectRef,
      mode,
      checkout,
      cancel.signal,
    );
    if (cancel.signal.aborted || prepared._tag === "Cancelled") {
      if (!cancel.signal.aborted) toastManager.close(toastId);
      // Dismissal frees the draft, but the server checkout runs on and a retry would race it.
      void checkout.then(
        () => setHandoff(null),
        () => setHandoff(null),
      );
      return;
    }
    setHandoff(null);
    if (prepared._tag === "Failure") {
      toastManager.update(toastId, {
        type: "error",
        title: m(
          msg`Could not prepare the ${select(
            { term: changeRequestTermKind(terminology) },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )} checkout`,
        ),
        description: checkoutFailureDescription(
          isAtomCommandInterrupted(prepared) ? undefined : squashAtomCommandFailure(prepared),
          m,
        ),
      });
      return "failed";
    }
    if (task === null) {
      toastManager.update(
        toastId,
        prepared.value.isOnPullRequestHead
          ? {
              type: "success",
              title: mode === "local" ? m(msg("Checked out here")) : m(msg("Checked out")),
              description:
                mode === "local"
                  ? m(
                      msg`This repository is on the ${select(
                        { term: changeRequestTermKind(terminology) },
                        {
                          mr: "merge request",
                          cr: "change request",
                          other: "pull request",
                        },
                      )}'s branch, with a thread open on it.`,
                    )
                  : m(
                      msg`The ${select(
                        { term: changeRequestTermKind(terminology) },
                        {
                          mr: "merge request",
                          cr: "change request",
                          other: "pull request",
                        },
                      )} is in its own worktree, with a thread open on it.`,
                    ),
            }
          : offHeadPullRequestCheckoutToast(terminology, m),
      );
      return;
    }
    writeHandoffToComposer(opened.draftId, task);
    toastManager.update(
      toastId,
      prepared.value.isOnPullRequestHead
        ? {
            type: "success",
            title: m(msg("Checkout ready")),
            description: m(msg("The task is in the composer. Read it over, then send.")),
          }
        : offHeadPullRequestCheckoutToast(terminology, m),
    );
  };

  return { handoff, startHandoff };
}
