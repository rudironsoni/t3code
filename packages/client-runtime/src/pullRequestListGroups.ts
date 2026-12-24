import type {
  PullRequestAction,
  PullRequestInvolvement,
  PullRequestListEntry,
  PullRequestListResult,
} from "@t3tools/contracts/pullRequest";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";

import type { PullRequestListControls } from "./pullRequestList.ts";
import {
  compareUpdateTimestamps,
  sortPullRequestsByRecency,
  type EnvironmentPullRequestEntry,
} from "./pullRequestListMerge.ts";
import { parsePullRequestQuery } from "./pullRequestQuery.ts";
import { sourceControlClients } from "./sourceControlClients.ts";
import { toSortableTimestamp } from "./state/threadSort.ts";
import { pullRequestAuthorPriority, pullRequestMergeReadinessTier } from "./threadPullRequests.ts";

export const PullRequestListSort = Schema.Literals([
  "ready",
  "blocked",
  "updated",
  "newest",
  "oldest",
  "largest",
  "smallest",
]);
export type PullRequestListSort = typeof PullRequestListSort.Type;

export type PullRequestGroupKey = "reviewRequested" | "authored" | "others";

export interface PullRequestGroup<Entry extends PullRequestListEntry = PullRequestListEntry> {
  readonly key: PullRequestGroupKey;
  readonly label: string;
  readonly entries: ReadonlyArray<Entry>;
}

export type PullRequestViewers = PullRequestListResult["viewers"];

type ScopedEntry = PullRequestListEntry & { readonly environmentId?: string };

const pullRequestViewerKey = (entry: ScopedEntry): string =>
  `${entry.environmentId ?? ""} ${entry.host}`;

const GROUP_LABELS: Record<PullRequestGroupKey, string> = {
  reviewRequested: msg("Review requested"),
  authored: msg("Authored"),
  others: msg("Others"),
};

function normalize(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

export function pullRequestEntryViewer(
  entry: ScopedEntry,
  viewers: PullRequestViewers,
): string | null {
  return normalize(entry.viewer ?? viewers[pullRequestViewerKey(entry)] ?? viewers[entry.host]);
}

function isAuthoredByViewer(entry: ScopedEntry, viewers: PullRequestViewers): boolean {
  const viewer = pullRequestEntryViewer(entry, viewers);
  return viewer !== null && normalize(entry.author?.login) === viewer;
}

export function filterPullRequestsByInvolvement<Entry extends ScopedEntry>(
  entries: ReadonlyArray<Entry>,
  viewers: PullRequestViewers,
  involvement: PullRequestInvolvement,
): ReadonlyArray<Entry> {
  if (involvement === "reviewing") {
    return entries.filter((entry) => entry.viewerReviewRequested);
  }
  if (involvement === "authored") {
    return entries.filter((entry) => isAuthoredByViewer(entry, viewers));
  }
  return entries;
}

export function groupPullRequestsByInvolvement<Entry extends ScopedEntry>(
  entries: ReadonlyArray<Entry>,
  viewers: PullRequestViewers,
): ReadonlyArray<PullRequestGroup<Entry>> {
  const buckets: Record<PullRequestGroupKey, Entry[]> = {
    reviewRequested: [],
    authored: [],
    others: [],
  };
  for (const entry of entries) {
    if (isAuthoredByViewer(entry, viewers)) {
      buckets.authored.push(entry);
    } else if (entry.viewerReviewRequested) {
      buckets.reviewRequested.push(entry);
    } else {
      buckets.others.push(entry);
    }
  }
  return (["authored", "reviewRequested", "others"] as const)
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, label: GROUP_LABELS[key], entries: buckets[key] }));
}

/** Recency pagination can introduce older priority rows; grouping pages would reorder read rows. */
export function partitionPullRequestsWithPriority<Entry extends PullRequestListEntry>(
  entries: ReadonlyArray<Entry>,
  authored: ReadonlyArray<Entry>,
  reviewRequested: ReadonlyArray<Entry>,
): ReadonlyArray<PullRequestGroup<Entry>> {
  // Matched by URL: each list may hold the pull request under a different environment.
  const authoredByKey = new Map(authored.map((entry) => [entry.url, entry]));
  const reviewByKey = new Map(
    reviewRequested.flatMap((entry) =>
      authoredByKey.has(entry.url) ? [] : [[entry.url, entry] as const],
    ),
  );
  const others: Entry[] = [];
  for (const entry of entries) {
    const key = entry.url;
    if (authoredByKey.has(key)) {
      authoredByKey.set(key, entry);
    } else if (reviewByKey.has(key)) {
      reviewByKey.set(key, entry);
    } else {
      others.push(entry);
    }
  }
  return (
    [
      {
        key: "authored",
        entries: sortPullRequestsByRecency([...authoredByKey.values()]),
      },
      {
        key: "reviewRequested",
        entries: sortPullRequestsByRecency([...reviewByKey.values()]),
      },
      { key: "others", entries: others },
    ] as const
  )
    .filter((group) => group.entries.length > 0)
    .map((group) => ({ ...group, label: GROUP_LABELS[group.key] }));
}

export function rankPullRequestsByMergeReadiness<Entry extends PullRequestListEntry>(
  entries: ReadonlyArray<Entry>,
  hasMeasuredSize: (entry: Entry) => boolean = (entry) => entry.additions + entry.deletions > 0,
): ReadonlyArray<Entry> {
  return entries
    .map((entry) => ({
      entry,
      tier: pullRequestMergeReadinessTier(entry),
      measured: Number(hasMeasuredSize(entry)),
      size: entry.additions + entry.deletions,
      updated: toSortableTimestamp(entry.updatedAt),
    }))
    .sort(
      (left, right) =>
        left.tier - right.tier ||
        right.measured - left.measured ||
        left.size - right.size ||
        compareUpdateTimestamps(left.updated, right.updated),
    )
    .map(({ entry }) => entry);
}

function rankByTierThenRecency<Entry extends PullRequestListEntry>(
  entries: ReadonlyArray<Entry>,
  tier: (entry: Entry) => number,
): ReadonlyArray<Entry> {
  return entries
    .map((entry) => ({ entry, tier: tier(entry), updated: toSortableTimestamp(entry.updatedAt) }))
    .sort(
      (left, right) =>
        left.tier - right.tier || compareUpdateTimestamps(left.updated, right.updated),
    )
    .map(({ entry }) => entry);
}

function rankPullRequestsBlockedOnAuthor<Entry extends PullRequestListEntry>(
  entries: ReadonlyArray<Entry>,
): ReadonlyArray<Entry> {
  return rankByTierThenRecency(entries, pullRequestAuthorPriority);
}

function rankPullRequestsBlockedOnReviewer<Entry extends PullRequestListEntry>(
  entries: ReadonlyArray<Entry>,
): ReadonlyArray<Entry> {
  return rankByTierThenRecency(entries, (entry) => (entry.state === "open" ? 0 : 1));
}

export function sortPullRequestGroups<Entry extends PullRequestListEntry>(
  groups: ReadonlyArray<PullRequestGroup<Entry>>,
  sort: PullRequestListSort,
  searchText: string,
  hasMeasuredSize: (entry: Entry) => boolean = (entry) => entry.additions + entry.deletions > 0,
  involvement: PullRequestInvolvement = "all",
): ReadonlyArray<PullRequestGroup<Entry>> {
  const sortWithinGroups = (rank: (entries: ReadonlyArray<Entry>) => ReadonlyArray<Entry>) =>
    groups.map((group) => ({ ...group, entries: rank(group.entries) }));

  if (sort === "ready") {
    return searchText.trim().length === 0
      ? sortWithinGroups((entries) => rankPullRequestsByMergeReadiness(entries, hasMeasuredSize))
      : groups;
  }
  if (sort === "blocked") {
    if (searchText.trim().length > 0) return groups;
    const role = (key: PullRequestGroupKey) =>
      key === "others" ? involvement : key === "authored" ? "authored" : "reviewing";
    return groups.map((group) => {
      const groupRole = role(group.key);
      if (groupRole === "all") return group;
      const rank =
        groupRole === "authored"
          ? rankPullRequestsBlockedOnAuthor
          : rankPullRequestsBlockedOnReviewer;
      return { ...group, entries: rank(group.entries) };
    });
  }
  if (sort === "updated") return groups;

  // Both modes rank by whether a row has a value, then the value; missing values go last.
  const byDate = sort === "newest" || sort === "oldest";
  const direction = sort === "newest" || sort === "largest" ? -1 : 1;
  return sortWithinGroups((entries) =>
    entries
      .map((entry) => {
        const updated = toSortableTimestamp(entry.updatedAt);
        if (byDate) {
          const created = toSortableTimestamp(entry.createdAt);
          const at = updated ?? created ?? 0;
          return { entry, known: Number(created !== null), value: created ?? 0, at };
        }
        return {
          entry,
          known: Number(hasMeasuredSize(entry)),
          value: entry.additions + entry.deletions,
          at: updated ?? toSortableTimestamp(entry.createdAt) ?? 0,
        };
      })
      .sort(
        (left, right) =>
          right.known - left.known || direction * (left.value - right.value) || right.at - left.at,
      )
      .map(({ entry }) => entry),
  );
}

/**
 * The groups a list shows for rows already filtered and in recency order: one per involvement, or
 * a single unlabeled group once the list is narrowed to one. `sort` applies within each group.
 */
export function groupPullRequestList<Entry extends ScopedEntry>(
  entries: ReadonlyArray<Entry>,
  controls: Pick<PullRequestListControls, "involvement" | "sort">,
  viewers: PullRequestViewers,
  query: string,
): ReadonlyArray<PullRequestGroup<Entry>> {
  const groups: ReadonlyArray<PullRequestGroup<Entry>> =
    controls.involvement === "all"
      ? groupPullRequestsByInvolvement(entries, viewers)
      : [{ key: "others", label: "", entries }];
  // The date orders of these controls are not the ones named here, and are already applied.
  if (controls.sort === "updated" || controls.sort === "created" || controls.sort === "oldest")
    return groups;
  return sortPullRequestGroups(
    groups,
    controls.sort,
    parsePullRequestQuery(query).text,
    undefined,
    controls.involvement,
  );
}

/** Whether an order ranks by size, which a row only has once its stats load. */
export const pullRequestSortNeedsStats = (sort: PullRequestListControls["sort"]): boolean =>
  sort === "ready" || sort === "largest" || sort === "smallest";

export type PullRequestListItem<Entry> =
  | {
      readonly type: "group";
      readonly key: PullRequestGroupKey;
      readonly label: string;
      readonly count: number;
    }
  | { readonly type: "pullRequest"; readonly entry: Entry };

/** Groups as one list's rows: a header, then its pull requests. An unlabeled group has no header. */
export function pullRequestListItems<Entry extends PullRequestListEntry>(
  groups: ReadonlyArray<PullRequestGroup<Entry>>,
): ReadonlyArray<PullRequestListItem<Entry>> {
  return groups.flatMap((group): ReadonlyArray<PullRequestListItem<Entry>> => {
    const rows = group.entries.map((entry) => ({ type: "pullRequest", entry }) as const);
    if (group.label === "") return rows;
    const { key, label, entries } = group;
    return [{ type: "group", key, label, count: entries.length }, ...rows];
  });
}

export type PullRequestQuickAction = "close" | "merge" | "ready" | "reopen";

export function pullRequestHostActions(
  providers: ReadonlyArray<PullRequestListResult["providers"][number]>,
): (
  entry: Pick<EnvironmentPullRequestEntry, "host" | "provider">,
) => ReadonlySet<PullRequestAction> {
  const byHost = new Map(
    providers.flatMap((provider) =>
      provider.actions === undefined
        ? []
        : [[provider.host.toLowerCase(), new Set(provider.actions)] as const],
    ),
  );
  const none = new Set<PullRequestAction>();
  return (entry) =>
    byHost.get(entry.host.toLowerCase()) ??
    sourceControlClients.find(entry.provider)?.changeRequestActionsWhenUnreported ??
    none;
}

export function pullRequestQuickActions(
  entry: Pick<EnvironmentPullRequestEntry, "state" | "isDraft">,
  hostActions: ReadonlySet<PullRequestAction>,
): ReadonlyArray<PullRequestQuickAction> {
  const forState: ReadonlyArray<PullRequestQuickAction> =
    entry.state === "merged"
      ? []
      : entry.state === "closed"
        ? ["reopen"]
        : entry.isDraft
          ? ["close", "ready"]
          : ["close", "merge"];
  return forState.filter((action) => hostActions.has(action));
}
