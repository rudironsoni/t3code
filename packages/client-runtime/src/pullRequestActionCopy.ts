import { GitCommandError } from "@t3tools/contracts/git";
import type { PullRequestAction } from "@t3tools/contracts/pullRequest";
import * as Schema from "effect/Schema";
import { msg, part, plural, select, type M } from "gt-i18n";

import { changeRequestTermKind, type ChangeRequestTermKind } from "./changeRequestTerm.ts";
import { sourceControlClients, type ChangeRequestTerminology } from "./sourceControlClients.ts";

const OPERATION_PREFIX = /^(?:Pull request|Issue) operation \w+ failed:\s*/iu;

const HOST_LABELS = sourceControlClients.definitions
  .map((definition) => definition.label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
  .join("|");

const TOOL_NOISE = [
  new RegExp(`^(${HOST_LABELS})?\\s*(cli|api)?\\s*(command\\s*)?failed\\.?$`, "iu"),
  /^exited? with (code|status) \d+\.?$/iu,
  /^unknown error\.?$/iu,
];

const FAILURE_DETAIL_MAX_LENGTH = 320;

/** A merge lands the head the reader was shown, so it refuses a head that moved since. */
export function mergeHeadPin(action: PullRequestAction, headSha: string | undefined) {
  return (action === "merge" || action === "enable-auto-merge") && headSha !== undefined
    ? { expectedHeadSha: headSha }
    : {};
}

export function readableFailure(failure: unknown, hint: string): string {
  const raw =
    failure instanceof Error ? failure.message : typeof failure === "string" ? failure : "";
  const detail = raw.replace(OPERATION_PREFIX, "").trim();
  if (detail.length === 0 || TOOL_NOISE.some((pattern) => pattern.test(detail))) return hint;
  if (detail.length <= FAILURE_DETAIL_MAX_LENGTH) return detail;
  let end = FAILURE_DETAIL_MAX_LENGTH - 1;
  const last = detail.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${detail.slice(0, end).trimEnd()}…`;
}

const isGitCommandError = Schema.is(GitCommandError);

export function checkoutFailureDescription(failure: unknown, m: M): string {
  const description = isGitCommandError(failure)
    ? failure.reason === undefined
      ? failure.detail
      : `${failure.detail} (${failure.reason})`
    : failure;
  return readableFailure(
    description,
    m(msg("Check that the branch still exists and is not checked out elsewhere, then try again.")),
  );
}

export const pullRequestActionSuccessLabels = (
  term: ChangeRequestTermKind,
  m: M,
): Record<PullRequestAction, string> => ({
  merge: m(msg("Merge requested")),
  ready: m(msg("Marked ready for review")),
  draft: m(msg("Converted to draft")),
  close: m(
    msg`${select(
      { term },
      {
        mr: "Merge request",
        cr: "Change request",
        other: "Pull request",
      },
    )} closed`,
  ),
  reopen: m(
    msg`${select(
      { term },
      {
        mr: "Merge request",
        cr: "Change request",
        other: "Pull request",
      },
    )} reopened`,
  ),
  "update-branch": m(msg("Branch updated with the base branch")),
  "enable-auto-merge": m(msg("Auto-merge enabled")),
  "disable-auto-merge": m(msg("Auto-merge disabled")),
  revert: m(
    msg`Revert ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )} opened`,
  ),
  "delete-branch": m(msg("Branch deleted")),
  "approve-workflows": m(msg("Workflows approved")),
});

export const pullRequestActionFailureLabels = (
  term: ChangeRequestTermKind,
  m: M,
): Record<PullRequestAction, string> => ({
  merge: m(
    msg`Could not merge this ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )}`,
  ),
  ready: m(msg("Could not mark this ready for review")),
  draft: m(msg("Could not convert this to a draft")),
  close: m(
    msg`Could not close this ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )}`,
  ),
  reopen: m(
    msg`Could not reopen this ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )}`,
  ),
  "update-branch": m(msg("Could not update this branch")),
  "enable-auto-merge": m(msg("Could not enable auto-merge")),
  "disable-auto-merge": m(msg("Could not disable auto-merge")),
  revert: m(
    msg`Could not open a revert ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )}`,
  ),
  "delete-branch": m(msg("Could not delete this branch")),
  "approve-workflows": m(msg("Could not approve workflows")),
});

export const pullRequestActionFailureHints = (
  term: ChangeRequestTermKind,
  m: M,
): Record<PullRequestAction, string> => ({
  merge: m(
    msg(
      "The host refused the merge. Check that you have write access, that the checks it requires have passed, and that the branch is not conflicting.",
    ),
  ),
  ready: m(msg("The host refused it. Check that you have write access to this repository.")),
  draft: m(msg("The host refused it. Check that you have write access to this repository.")),
  close: m(msg("The host refused it. Check that you have write access, or that you opened it.")),
  reopen: m(
    msg("The host refused it. Check that you have write access, and that the branch still exists."),
  ),
  "update-branch": m(
    msg(
      "The host refused it. Check that you have write access, and that the base branch has not diverged in a way the host cannot merge.",
    ),
  ),
  "enable-auto-merge": m(
    msg(
      "The host refused it. Check that auto-merge is enabled for this repository and that you have write access.",
    ),
  ),
  "disable-auto-merge": m(
    msg("The host refused it. Check that you have write access to this repository."),
  ),
  revert: m(
    msg`The host refused it. Check that you have write access and that this ${select(
      { term },
      {
        mr: "merge request",
        cr: "change request",
        other: "pull request",
      },
    )} was merged on the host.`,
  ),
  "delete-branch": m(
    msg(
      "The host refused it. Check that you have write access to the source repository and that the branch has not moved since this page loaded.",
    ),
  ),
  "approve-workflows": m(
    msg(
      "The host refused it. Check that you have Actions write access and that these workflow runs are still awaiting approval.",
    ),
  ),
});

/** Toast title for closing several at once; list the failures below it when `closed < total`. */
export function pullRequestCloseBatchTitle(closed: number, total: number, m: M): string {
  return closed < total
    ? m(
        msg`${plural(
          { total },
          {
            one: part`Closed ${{ closed }} of ${{ total }} pull request`,
            other: part`Closed ${{ closed }} of ${{ total }} pull requests`,
          },
        )}`,
      )
    : m(
        msg`${plural(
          { closed },
          {
            one: part`Closed ${{ closed }} pull request`,
            other: part`Closed ${{ closed }} pull requests`,
          },
        )}`,
      );
}

export function offHeadPullRequestCheckoutToast(terminology: ChangeRequestTerminology, m: M) {
  return {
    type: "warning",
    title: m(msg("Checked out, but not confirmed on the latest commit")),
    description: m(
      msg`This checkout could not be confirmed at the ${select(
        { term: changeRequestTermKind(terminology) },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )}'s latest commit, so its code may differ. Local commits or uncommitted work keep a checkout where it is.`,
    ),
  } as const;
}
