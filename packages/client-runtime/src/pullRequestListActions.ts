import type { PullRequestDetail, PullRequestMergeMethod } from "@t3tools/contracts/pullRequest";
import { msg, part, plural, select, type M } from "gt-i18n";

import { changeRequestTermKind, type ChangeRequestTermKind } from "./changeRequestTerm.ts";
import { pullRequestCloseBatchTitle } from "./pullRequestActionCopy.ts";
import {
  allowedPullRequestMergeMethods,
  canPerformPullRequestAction,
  type PullRequestActionSubject,
} from "./pullRequestActions.ts";
import type { PullRequestListAnsweredHead } from "./pullRequestList.ts";
import {
  pullRequestHostActions,
  pullRequestQuickActions,
  type PullRequestQuickAction,
} from "./pullRequestListGroups.ts";
import type { EnvironmentPullRequestEntry } from "./pullRequestListMerge.ts";
import { sourceControlClients } from "./sourceControlClients.ts";

type Row = Pick<
  EnvironmentPullRequestEntry,
  "environmentId" | "host" | "provider" | "state" | "isDraft"
>;

/** The quick actions each row's own environment and host offer for the state it is in. */
export function pullRequestRowActions(
  answeredHeads: readonly PullRequestListAnsweredHead[],
): (entry: Row) => readonly PullRequestQuickAction[] {
  const byEnvironment = new Map(
    answeredHeads.map(({ environmentId, head }) => [
      environmentId,
      pullRequestHostActions(head.providers),
    ]),
  );
  const unreported = pullRequestHostActions([]);
  return (entry) =>
    pullRequestQuickActions(entry, (byEnvironment.get(entry.environmentId) ?? unreported)(entry));
}

export function pullRequestStackMergeHint(term: ChangeRequestTermKind, m: M): string {
  return m(
    msg`Open this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} to merge its stack`,
  );
}

export function pullRequestMergePrompt(
  pr: Pick<PullRequestDetail, "number" | "baseBranch">,
  method: PullRequestMergeMethod,
  term: ChangeRequestTermKind,
  m: M,
) {
  // ICU keys cannot contain "-".
  const kind = method === "fast-forward" ? "fastForward" : method;
  return {
    title: m(
      msg`Merge ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })}?`,
    ),
    message: m(
      msg`Merge #${{ number: pr.number }} into ${{ branch: pr.baseBranch }} using ${select({ kind }, { squash: "squash", merge: "merge", rebase: "rebase", fastForward: "fast-forward", other: part`${{ method }}` })}.`,
    ),
  };
}

/** For `runAction`'s `resolveMergeMethod`: the confirmed method, refused once the host drops it. */
export const confirmedPullRequestMergeMethod =
  (method: PullRequestMergeMethod, term: ChangeRequestTermKind, m: M) =>
  (fresh: PullRequestActionSubject): PullRequestMergeMethod => {
    if (
      canPerformPullRequestAction(fresh, "merge") &&
      !fresh.unresolvedThreadsBlockMerge &&
      allowedPullRequestMergeMethods(fresh).includes(method)
    )
      return method;
    throw new Error(
      m(
        msg`The ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} changed. Refresh before merging.`,
      ),
    );
  };

/** Asks before closing several at once, in the hosts' own noun when they share one. */
export function pullRequestCloseBatchPrompt(
  entries: readonly Pick<Row, "provider">[],
  m: M,
): { readonly title: string; readonly message: string } {
  const terms = new Set(
    entries.map(({ provider }) =>
      changeRequestTermKind(sourceControlClients.get(provider).changeRequest),
    ),
  );
  const [term] = terms.size === 1 ? terms : (["pr"] as const);
  const count = entries.length;
  return {
    title:
      term === "mr"
        ? m(
            msg`${plural({ count }, { one: part`Close ${{ count }} merge request?`, other: part`Close ${{ count }} merge requests?` })}`,
          )
        : term === "cr"
          ? m(
              msg`${plural({ count }, { one: part`Close ${{ count }} change request?`, other: part`Close ${{ count }} change requests?` })}`,
            )
          : m(
              msg`${plural({ count }, { one: part`Close ${{ count }} pull request?`, other: part`Close ${{ count }} pull requests?` })}`,
            ),
    message: m(msg("They close without merging. You can reopen them later.")),
  };
}

const SHOWN_FAILURES = 3;
/** Hosts rate-limit bursts of writes, and "Select all" can pick a long list. */
const CLOSES_AT_ONCE = 4;

/** Closes each entry on its own, so one refusal does not stop the rest. */
export async function closePullRequestBatch<Entry extends { readonly number: number }>(
  entries: readonly Entry[],
  /** Resolves to why the host refused, or null once closed. */
  close: (entry: Entry) => Promise<string | null>,
  m: M,
): Promise<{
  readonly closed: readonly Entry[];
  readonly failure: { readonly title: string; readonly message: string } | null;
}> {
  const refusalByEntry = new Map<Entry, string | null>();
  const waiting = entries.values();
  const closeWaiting = async () => {
    for (const entry of waiting) refusalByEntry.set(entry, await close(entry));
  };
  await Promise.all(Array.from({ length: CLOSES_AT_ONCE }, closeWaiting));
  const closed = entries.filter((entry) => refusalByEntry.get(entry) === null);
  const refusals = entries.flatMap((entry) => {
    const refusal = refusalByEntry.get(entry);
    return typeof refusal === "string" ? [`#${entry.number}: ${refusal}`] : [];
  });
  const unlisted = refusals.length - SHOWN_FAILURES;
  return {
    closed,
    failure: refusals.length
      ? {
          title: pullRequestCloseBatchTitle(closed.length, entries.length, m),
          message: [
            ...refusals.slice(0, SHOWN_FAILURES),
            ...(unlisted > 0
              ? [
                  m(
                    msg`${plural({ count: unlisted }, { one: part`${{ count: unlisted }} more could not be closed`, other: part`${{ count: unlisted }} more could not be closed` })}`,
                  ),
                ]
              : []),
          ].join("\n"),
        }
      : null,
  };
}
