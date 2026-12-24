import type { PullRequestRef, PullRequestStack } from "@t3tools/contracts/pullRequest";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { mSource, msg, part, plural, select, type M } from "gt-i18n";

import type { ChangeRequestTermKind } from "./changeRequestTerm.ts";

/** Why a stack cannot merge through a layer; each client words it. */
export type PullRequestStackMergeBlocker =
  | "not-in-stack"
  | "no-open-layers"
  | "closed-layers"
  | "draft-layers"
  | "missing-revisions";

/** The layers a merge through `number` lands, bottom first, with the heads it pins. */
export function pullRequestStackMergeScope(stack: PullRequestStack, number: number) {
  const position = stack.layers.findIndex((layer) => layer.number === number);
  const layers = stack.layers.slice(0, position + 1).filter((layer) => layer.state !== "merged");
  const heads = layers.flatMap((layer) =>
    layer.headSha ? [{ number: layer.number, headSha: layer.headSha }] : [],
  );
  const blocker: PullRequestStackMergeBlocker | null =
    position < 0
      ? "not-in-stack"
      : stack.layers[position]?.state !== "open" || layers.length === 0
        ? "no-open-layers"
        : layers.some((layer) => layer.state !== "open")
          ? "closed-layers"
          : layers.some((layer) => layer.isDraft)
            ? "draft-layers"
            : heads.length !== layers.length
              ? "missing-revisions"
              : null;
  return { position: position + 1, layers, heads, blocker };
}

/** What a rebase moves: every unmerged layer, sent as the top layer's `update-branch`. */
export function pullRequestStackRebaseScope(stack: PullRequestStack) {
  const layers = stack.layers.filter((layer) => layer.state !== "merged");
  const heads = layers.flatMap((layer) =>
    layer.headSha ? [{ number: layer.number, headSha: layer.headSha }] : [],
  );
  return {
    top: stack.layers.at(-1),
    layers,
    heads,
    canRebase:
      layers.length > 0 &&
      heads.length === layers.length &&
      layers.every((layer) => layer.state === "open"),
  };
}

export function pullRequestStackRebaseConfirmation(
  input: { readonly count: number; readonly base: string; readonly term: ChangeRequestTermKind },
  resolve: M = mSource,
) {
  const { count, base, term } = input;
  return {
    title: resolve(
      msg`${plural(
        { count },
        {
          one: part`Rebase ${{ count }} ${select(
            { term },
            { mr: "merge request", cr: "change request", other: "pull request" },
          )}?`,
          other: part`Rebase ${{ count }} ${select(
            { term },
            { mr: "merge requests", cr: "change requests", other: "pull requests" },
          )}?`,
        },
      )}`,
    ),
    description: resolve(
      msg`Rebase the remote branches from bottom to top onto ${{ base }}. This rewrites branch history and may restart checks. If a layer fails, earlier updates remain.`,
    ),
  };
}

/** Saved membership supplies navigation while offline, never revisions for a merge. */
export function savedPullRequestStack(
  links: readonly ThreadPullRequestLink[],
  reference: PullRequestRef,
): PullRequestStack | null {
  const matches = links.filter(
    (link) =>
      link.source !== "stack-dismissed" &&
      link.host.toLowerCase() === reference.host?.toLowerCase() &&
      link.repository.toLowerCase() === reference.repository.toLowerCase(),
  );
  const candidates = matches.filter(
    (link) =>
      link.number === reference.number ||
      link.stack?.layers.some((layer) => layer.number === reference.number),
  );
  const newest = [...candidates].sort(
    (a, b) =>
      Date.parse(b.snapshot?.syncedAt ?? b.linkedAt) -
      Date.parse(a.snapshot?.syncedAt ?? a.linkedAt),
  )[0]?.stack;
  if (!newest?.layers.some((layer) => layer.number === reference.number)) return null;
  return {
    ...newest,
    layers: newest.layers.map((layer) => {
      const snapshot = [...matches]
        .filter((link) => link.number === layer.number)
        .sort(
          (a, b) =>
            Date.parse(b.snapshot?.syncedAt ?? b.linkedAt) -
            Date.parse(a.snapshot?.syncedAt ?? a.linkedAt),
        )[0]?.snapshot;
      return {
        number: layer.number,
        headBranch: layer.headBranch,
        state: layer.state,
        ...(snapshot ? { title: snapshot.title, isDraft: snapshot.isDraft } : {}),
      };
    }),
  };
}

/** The list summary describes the layer it was opened from, so another layer's route drops it. */
export function pullRequestLayerParams<Params extends { readonly initialSummary?: unknown }>(
  params: Params,
  number: number,
) {
  const { initialSummary: _, ...layer } = params;
  return { ...layer, number };
}

/** A server that merges stacks only merges one layer alone once the host said it has no stack. */
export function singlePullRequestMergeAllowed(input: {
  readonly supportsStackActions: boolean;
  readonly hasStack: boolean;
  readonly isFresh: boolean;
}) {
  return !input.supportsStackActions || (!input.hasStack && input.isFresh);
}

export function pullRequestStackMergeLabel(
  label: string,
  count: number,
  number: number,
  resolve: M = mSource,
) {
  return resolve(
    msg`${plural(
      { count },
      {
        one: part`${{ label }}, ${{ count }} stack layer through #${{ number }}`,
        other: part`${{ label }}, ${{ count }} stack layers through #${{ number }}`,
      },
    )}`,
  );
}
