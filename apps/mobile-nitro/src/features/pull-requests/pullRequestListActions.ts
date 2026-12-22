import { resolveChangeRequestLinkTarget } from "@t3tools/client-runtime/change-request-links";
import {
  mergeHeadPin,
  pullRequestActionFailureHints,
  readableFailure,
} from "@t3tools/client-runtime/pull-request-action-copy";
import {
  closePullRequestBatch,
  confirmedPullRequestMergeMethod,
  pullRequestMergePrompt,
  pullRequestStackMergeHint,
} from "@t3tools/client-runtime/pull-request-list-actions";
import type { PullRequestQuickAction } from "@t3tools/client-runtime/pull-request-list-groups";
import { parsePullRequestReference } from "@t3tools/client-runtime/pull-request-link-input";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  executeAtomQuery,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetail, PullRequestMergeMethod } from "@t3tools/contracts/pullRequest";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Atom from "effect/reactivity/Atom";
import { msg, select } from "gt-i18n";
import type { StackNavigationProp } from "nitro-ui-navigation";

import { m as mNow, type MessageResolver } from "../../i18n/messages.ts";
import { selectSplitDetail, type SplitRole } from "../../navigation/splitView.ts";
import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { commandError, forgeEnvironmentsAtom, pullRequests } from "../../state/forge.ts";
import { readPreferences } from "../../state/preferences.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment } from "../../state/server.ts";
import { environmentProjects } from "../../state/threads.ts";
import type { MenuEntry } from "../../ui/ContextMenu.tsx";
import { confirmAlert, copyText, shareUrl, showAlert } from "../../ui/uikit.ts";
import {
  changeRequestTerm,
  changeRequestTermKind,
  pullRequestActionLabel,
} from "./pullRequestActions.ts";
import {
  MERGE_METHOD_LABELS,
  mergeUnavailableReason,
  resolveMergeMethod,
} from "./pullRequestPresentation.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import type { EnvironmentPullRequestListEntry } from "./pullRequestList.ts";
import { canPerformPullRequestAction } from "@t3tools/client-runtime/pull-request-actions";

function entryParams(entry: EnvironmentPullRequestListEntry): DetailRoutes["PullRequest"] {
  return {
    environmentId: entry.environmentId,
    projectId: entry.projectId,
    host: entry.host,
    repository: entry.repository,
    number: entry.number,
    title: `#${entry.number}`,
    initialSummary: entry,
  };
}

/**
 * apps/mobile's useOpenPullRequestReference: a pull request URL submitted in the list search opens
 * that pull request, through any project on its host. False leaves the text to search as typed.
 */
export function openPullRequestReference(
  navigation: StackNavigationProp<DetailRoutes>,
  query: string,
  splitRole: SplitRole | null,
): boolean {
  const reference = parsePullRequestReference(query);
  if (reference === null) return false;
  // Server configs are cached, so a loaded one says nothing about the machine being reachable.
  const environments = appAtomRegistry.get(forgeEnvironmentsAtom);
  const target = resolveChangeRequestLinkTarget({
    url: reference,
    projects: appAtomRegistry.get(environmentProjects.projectsAtom),
    configLoaded: (environmentId) =>
      environments.some(
        (environment) =>
          environment.environmentId === environmentId &&
          environment.connected &&
          environment.pullRequests,
      ),
    lendHostProject: true,
  });
  if (target === null) return false;
  selectSplitDetail<DetailRoutes, "PullRequest">(navigation, splitRole, "PullRequest", {
    environmentId: target.project.environmentId,
    projectId: target.project.id,
    repository: target.repository,
    number: target.number,
    title: `#${target.number}`,
    ...(target.host === undefined ? {} : { host: target.host }),
  });
  return true;
}

/** Whether rows of the environment offer state changes; one boolean, so rows rarely re-render. */
export const pullRequestRowsWritableAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get) =>
      get(pullRequests.runAction.permissionAtom(environmentId)) &&
      get(forgeEnvironmentsAtom).some(
        (environment) => environment.environmentId === environmentId && environment.connected,
      ),
  ),
);

/** The environments, of a JSON list of ids, whose rows offer state changes. */
export const writableEnvironmentsAtom = Atom.family((ids: string) =>
  Atom.make(
    (get) =>
      new Set(
        (JSON.parse(ids) as EnvironmentId[]).filter((id) => get(pullRequestRowsWritableAtom(id))),
      ),
  ),
);

/** apps/mobile's PR row long-press menu; `writable` when this session may act on the PR. */
export function pullRequestRowMenu(
  entry: EnvironmentPullRequestListEntry,
  writable: boolean,
  /** What the row's host offers for the state it is in. */
  offered: readonly PullRequestQuickAction[],
  resolve: MessageResolver,
): ReadonlyArray<MenuEntry> {
  const term = changeRequestTerm(entry.provider);
  return [
    {
      id: "open",
      title: resolve(
        msg`Open ${select({ term: changeRequestTermKind(term) }, { mr: "merge request", cr: "change request", other: "pull request" })}`,
      ),
      systemImage: "arrow.up.right",
    },
    ...(writable && entry.state === "open"
      ? [
          {
            id: "request-review",
            title: resolve(msg("Request review")),
            systemImage: "person.badge.plus",
          },
          {
            id: entry.isDraft ? "ready" : "draft",
            title: entry.isDraft
              ? resolve(msg("Mark ready for review"))
              : resolve(msg("Convert to draft")),
            systemImage: "pencil",
          },
          ...(offered.includes("merge")
            ? [
                {
                  id: "merge",
                  title: pullRequestActionLabel("merge", term, resolve),
                  systemImage: "arrow.triangle.merge",
                  ...(entry.stack
                    ? {
                        subtitle: pullRequestStackMergeHint(changeRequestTermKind(term), resolve),
                        disabled: true,
                      }
                    : {}),
                },
              ]
            : []),
          {
            id: "close",
            title: pullRequestActionLabel("close", term, resolve),
            systemImage: "xmark",
            destructive: true,
          },
        ]
      : writable && entry.state === "closed"
        ? [
            {
              id: "reopen",
              title: pullRequestActionLabel("reopen", term, resolve),
              systemImage: "arrow.clockwise",
            },
          ]
        : []),
    ...(writable && offered.includes("close")
      ? [
          {
            id: "select",
            title: resolve(
              msg({ context: "verb, enters multi-select mode for pull requests" })`Select`,
            ),
            systemImage: "checkmark.circle",
          },
        ]
      : []),
    { id: "share", title: resolve(msg("Share…")), systemImage: "square.and.arrow.up" },
    { id: "copy", title: resolve(msg("Copy link")), systemImage: "link" },
    {
      id: "provider",
      title: resolve(msg`Open on ${{ provider: sourceControlClients.get(entry.provider).label }}`),
      systemImage: "safari",
    },
  ];
}

type TermKind = ReturnType<typeof changeRequestTermKind>;

const unavailable = (term: TermKind) =>
  mNow(
    msg`This action isn't available for this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}.`,
  );

const readDetail = (entry: EnvironmentPullRequestListEntry) =>
  executeAtomQuery(appAtomRegistry, pullRequests.detail(pullRequestTarget(entryParams(entry))), {
    refresh: true,
    reportFailure: false,
  });

let pending = false;

/** Runs one row's work at a time, saying so to a second; `work` resolves to why it failed, or null. */
async function exclusively(failureTitle: string, work: () => Promise<string | null>) {
  if (pending) {
    void showAlert(failureTitle, mNow(msg("Another change is still running. Try again shortly.")));
    return;
  }
  pending = true;
  const failure = await work().finally(() => {
    pending = false;
  });
  if (failure !== null) void showAlert(failureTitle, failure);
}

/** Reads the PR fresh, so a row's stale summary never decides what the host is asked to do. */
function act(
  navigation: StackNavigationProp<DetailRoutes>,
  entry: EnvironmentPullRequestListEntry,
  action: "request-review" | "ready" | "draft" | "close" | "reopen",
  splitRole: SplitRole | null = null,
) {
  const term = changeRequestTermKind(changeRequestTerm(entry.provider));
  const target = pullRequestTarget(entryParams(entry));
  const failureTitle = mNow(
    msg`Couldn't update this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}`,
  );
  return exclusively(failureTitle, async () => {
    const response = await readDetail(entry);
    if (response._tag === "Failure") return commandError(response);
    const pr = response.value;
    if (action === "request-review") {
      if (
        !appAtomRegistry.get(pullRequests.requestReviewers.permissionAtom(entry.environmentId)) ||
        pr.state !== "open" ||
        !pr.capabilities.reviewers.request ||
        !pr.viewerPermissions.requestReviewers
      )
        return mNow(
          msg`Review requests aren't available for this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}.`,
        );
      selectSplitDetail<DetailRoutes, "PullRequest">(
        navigation,
        splitRole,
        "PullRequest",
        entryParams(entry),
      );
      navigation.push("PullRequestReviewers", entryParams(entry));
      return null;
    }
    if (
      !appAtomRegistry.get(pullRequests.runAction.permissionAtom(entry.environmentId)) ||
      !canPerformPullRequestAction(pr, action)
    )
      return unavailable(term);
    return commandError(
      await runAtomCommand(
        appAtomRegistry,
        pullRequests.runAction,
        { ...target, input: { ...target.input, action } },
        { reportFailure: false },
      ),
    );
  });
}

async function merge(entry: EnvironmentPullRequestListEntry, refreshList: () => void) {
  const { environmentId } = entry;
  const term = changeRequestTermKind(changeRequestTerm(entry.provider));
  const target = pullRequestTarget(entryParams(entry));
  const failureTitle = mNow(msg("Couldn't complete the merge action"));
  const ready: { readonly pr: PullRequestDetail; readonly method: PullRequestMergeMethod }[] = [];
  await exclusively(failureTitle, async () => {
    const response = await readDetail(entry);
    if (response._tag === "Failure") return commandError(response);
    const pr = response.value;
    const canWrite = appAtomRegistry.get(pullRequests.runAction.permissionAtom(environmentId));
    const reason = mergeUnavailableReason(pr, canWrite, term, mNow);
    if (reason !== null) return reason;
    const settings = appAtomRegistry.get(
      serverEnvironment.configValueAtom(environmentId),
    )?.settings;
    const method = resolveMergeMethod(
      pr,
      null,
      settings
        ? resolveProjectSettings(settings, entry.projectId).settings.pullRequestMergeMethod
        : null,
      readPreferences().pullRequestMergeMethod,
    );
    if (!method || pr.mergeQueue) return unavailable(term);
    ready.push({ pr, method });
    return null;
  });
  const [checked] = ready;
  if (!checked) return;
  const { pr, method } = checked;
  const confirmed = await confirmAlert({
    ...pullRequestMergePrompt(pr, method, term, mNow),
    confirmTitle: mNow(MERGE_METHOD_LABELS[method]),
  });
  if (!confirmed) return;
  await exclusively(failureTitle, async () => {
    const result = await runAtomCommand(
      appAtomRegistry,
      pullRequests.runAction,
      {
        ...target,
        input: {
          ...target.input,
          action: "merge",
          ...mergeHeadPin("merge", pr.headSha),
          resolveMergeMethod: confirmedPullRequestMergeMethod(method, term, mNow),
        },
      },
      { reportFailure: false },
    );
    // A host may queue the merge, so an answer without the new state only refreshes.
    if (result._tag === "Success" && result.value === undefined) refreshList();
    return commandError(result);
  });
}

/** Closes the entries, names the ones a host refused, and resolves to those that closed. */
export async function closePullRequests(entries: readonly EnvironmentPullRequestListEntry[]) {
  const { closed, failure } = await closePullRequestBatch(
    entries,
    async (entry) => {
      const target = pullRequestTarget(entryParams(entry));
      const result = await runAtomCommand(
        appAtomRegistry,
        pullRequests.runAction,
        { ...target, input: { ...target.input, action: "close" } },
        { reportFailure: false },
      );
      if (result._tag !== "Failure") return null;
      const term = changeRequestTermKind(changeRequestTerm(entry.provider));
      return readableFailure(
        squashAtomCommandFailure(result),
        pullRequestActionFailureHints(term, mNow).close,
      );
    },
    mNow,
  );
  if (failure) void showAlert(failure.title, failure.message);
  return closed;
}

export function selectPullRequestRowAction(
  navigation: StackNavigationProp<DetailRoutes>,
  entry: EnvironmentPullRequestListEntry,
  id: string,
  splitRole: SplitRole | null,
  refreshList: () => void,
) {
  switch (id) {
    case "open":
      selectSplitDetail<DetailRoutes, "PullRequest">(
        navigation,
        splitRole,
        "PullRequest",
        entryParams(entry),
      );
      return;
    case "request-review":
      void act(navigation, entry, id, splitRole);
      return;
    case "merge":
      void merge(entry, refreshList);
      return;
    case "copy":
      copyText(entry.url);
      return;
    case "share":
      shareUrl(entry.url);
      return;
    case "provider":
      openUrl(entry.url);
      return;
    case "close":
    case "reopen":
    case "ready":
    case "draft": {
      const label = pullRequestActionLabel(id, changeRequestTerm(entry.provider), mNow);
      void confirmAlert({
        title: mNow(msg`${{ action: label }}?`),
        message: `#${entry.number} · ${entry.title}`,
        confirmTitle: label,
        destructive: id === "close",
      }).then((confirmed) => {
        if (confirmed) void act(navigation, entry, id);
      });
    }
  }
}
