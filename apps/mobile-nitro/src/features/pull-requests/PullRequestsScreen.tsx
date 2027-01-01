import { useAtom, useAtomValue } from "@effect/atom-react";
import {
  distinctIgnoringCase,
  filterPullRequestList,
  pullRequestListCoveredRepositories,
  pullRequestHostChoices,
  pullRequestListFacets,
  pullRequestListHosts,
  pullRequestListRowsAreEqual,
  pullRequestProjectChoices,
  pullRequestViewMatches,
  withoutScratchProjectScope,
} from "@t3tools/client-runtime/pull-request-list";
import { pullRequestRowActions } from "@t3tools/client-runtime/pull-request-list-actions";
import {
  groupPullRequestList,
  pullRequestListItems,
  pullRequestSortNeedsStats,
} from "@t3tools/client-runtime/pull-request-list-groups";
import {
  applyPullRequestFilterChange,
  parsePullRequestQuery,
  pullRequestMenuFilters,
  typedAuthorsConflict,
} from "@t3tools/client-runtime/pull-request-query";
import { msg } from "gt-i18n";
import {
  createContext,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "nitro-ui-core";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import {
  ListDataSource,
  List,
  type ListDataSourceConfig,
  type ListItem,
  type ListRenderers,
  View,
} from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { useSelectedSplitDetail } from "../../navigation/rootNavigation.ts";
import { useIsSplitExpanded, useSplitRole } from "../../navigation/splitView.ts";
import type { DetailRoutes } from "../../routes.ts";
import { forgeEnvironmentsAtom } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { appReturningAtom, environmentProjects } from "../../state/threads.ts";
import { ContextMenu } from "../../ui/ContextMenu.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { NavigationBar, useSearchField } from "../../ui/NavigationBar.tsx";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { isListScrolling, waitForScrollIdle } from "../../ui/uikit.ts";
import {
  FORGE_LIST_SKELETON_ROWS,
  ForgeListGroupHeader,
  ForgeListMoreRow,
  ForgeListNotice,
  ForgeListRowSkeleton,
} from "../forge/ForgeListRow.tsx";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { SavedViewsChip } from "../forge/SavedViews.tsx";
import { useForgeListTitle } from "../forge/forgeList.tsx";
import {
  type EnvironmentPullRequestListEntry,
  pullRequestListInput,
  pullRequestListNotices,
  pullRequestListQueryAtom,
} from "./pullRequestList.ts";
import { PullRequestListFilters, usePullRequestListFilters } from "./PullRequestListFilters.tsx";
import {
  closePullRequests,
  pullRequestRowMenu,
  pullRequestRowsWritableAtom,
  openPullRequestReference,
  selectPullRequestRowAction,
  writableEnvironmentsAtom,
} from "./pullRequestListActions.ts";
import { PullRequestListRow } from "./PullRequestListRow.tsx";
import { usePullRequestList } from "./usePullRequestList.ts";
import { usePullRequestListControls } from "./usePullRequestListControls.ts";
import { pullRequestSelectionKey, usePullRequestSelection } from "./usePullRequestSelection.tsx";

type Rows = {
  filters: Record<string, never>;
  group: { readonly label: string; readonly count: number };
  pullRequest: {
    readonly entry: EnvironmentPullRequestListEntry;
    readonly selected: boolean;
    /** Whether the selection holds it; null while not selecting. */
    readonly picked: boolean | "unavailable" | null;
  };
  notice: { readonly message: string };
  message: { readonly icon: string; readonly title: string; readonly detail: string };
  skeleton: { readonly index: number };
  more: { readonly loading: boolean; readonly error: string | null };
};

const FiltersBarContext = createContext<ReactNode>(null);

function FiltersRow() {
  return <>{useContext(FiltersBarContext)}</>;
}

const RowActionsContext = createContext<{
  readonly offered: ReturnType<typeof pullRequestRowActions>;
  readonly startSelection: (entry: EnvironmentPullRequestListEntry) => void;
  readonly toggleSelected: (entry: EnvironmentPullRequestListEntry) => void;
  readonly refreshList: () => void;
}>({
  offered: () => [],
  startSelection: () => {},
  toggleSelected: () => {},
  refreshList: () => {},
});

const PullRequestRow = memo(function PullRequestRow(props: Rows["pullRequest"]) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const splitRole = useSplitRole();
  const { entry, picked } = props;
  const m = useMessages();
  const { offered, startSelection, toggleSelected, refreshList } = useContext(RowActionsContext);
  const menuItems = () =>
    pullRequestRowMenu(
      entry,
      appAtomRegistry.get(pullRequestRowsWritableAtom(entry.environmentId)),
      offered(entry),
      m,
    );
  if (picked !== null) {
    const title = `#${entry.number} ${entry.title}`;
    return (
      <View style={{ opacity: picked === "unavailable" ? 0.45 : 1 }}>
        <View isUserInteractionEnabled={false}>
          <PullRequestListRow
            entry={entry}
            selected={picked === true}
            picked={picked === true}
            onPress={() => {}}
          />
        </View>
        {picked === "unavailable" ? null : (
          <MenuOverlay
            items={[]}
            onSelect={() => {}}
            onPress={() => toggleSelected(entry)}
            accessibilityTitle={
              picked ? m(msg`${{ title }} (selected)`) : m(msg`${{ title }} (not selected)`)
            }
          />
        )}
      </View>
    );
  }
  return (
    <ContextMenu
      items={menuItems}
      onSelect={(id) => {
        if (id === "select") startSelection(entry);
        else selectPullRequestRowAction(navigation, entry, id, splitRole, refreshList);
      }}
    >
      <PullRequestListRow
        entry={entry}
        selected={props.selected}
        onPress={() =>
          selectPullRequestRowAction(navigation, entry, "open", splitRole, refreshList)
        }
      />
    </ContextMenu>
  );
});

const rowContent: NonNullable<ListDataSourceConfig<Rows>["isContentEqualByType"]> = {
  filters: () => true,
  group: (left, right) =>
    left.data.label === right.data.label && left.data.count === right.data.count,
  pullRequest: (left, right) =>
    left.data.selected === right.data.selected &&
    left.data.picked === right.data.picked &&
    pullRequestListRowsAreEqual(left.data.entry, right.data.entry),
  notice: (left, right) => left.data.message === right.data.message,
  message: (left, right) =>
    left.data.icon === right.data.icon &&
    left.data.title === right.data.title &&
    left.data.detail === right.data.detail,
  skeleton: (left, right) => left.data.index === right.data.index,
  more: (left, right) =>
    left.data.loading === right.data.loading && left.data.error === right.data.error,
};

function sameListItem<Key extends keyof Rows & string>(
  previous: ListItem<Rows, Key>,
  next: ListItem<Rows, Key>,
): boolean {
  return (
    previous.type === next.type &&
    previous.key === next.key &&
    previous.width === next.width &&
    previous.height === next.height &&
    rowContent[next.type]?.(previous, next) === true
  );
}

const LoadMoreContext = createContext<{
  readonly loadMore: () => void;
  readonly retry: () => void;
}>({ loadMore: () => {}, retry: () => {} });

function MoreRow(props: Rows["more"]) {
  const { loadMore, retry } = useContext(LoadMoreContext);
  return (
    <ForgeListMoreRow
      loading={props.loading}
      error={props.error}
      onLoadMore={loadMore}
      onRetry={retry}
    />
  );
}

const renderers: ListRenderers<Rows> = {
  filters: () => <FiltersRow />,
  group: ({ item }) => <ForgeListGroupHeader label={item.data.label} count={item.data.count} />,
  pullRequest: ({ item }) => (
    <PullRequestRow
      entry={item.data.entry}
      selected={item.data.selected}
      picked={item.data.picked}
    />
  ),
  notice: ({ item }) => <ForgeListNotice message={item.data.message} />,
  message: ({ item }) => (
    <ListMessage icon={item.data.icon} title={item.data.title} detail={item.data.detail} />
  ),
  skeleton: ({ item }) => <ForgeListRowSkeleton index={item.data.index} />,
  more: ({ item }) => <MoreRow loading={item.data.loading} error={item.data.error} />,
};

export function PullRequestsScreen() {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("left", "right");
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const splitRole = useSplitRole();
  const selectedSplitDetail = useSelectedSplitDetail("PullRequests");
  const selectedPrKey =
    splitRole === "sidebar" &&
    selectedSplitDetail?.name === "PullRequest" &&
    typeof selectedSplitDetail.params.environmentId === "string" &&
    typeof selectedSplitDetail.params.repository === "string" &&
    typeof selectedSplitDetail.params.number === "number"
      ? `${selectedSplitDetail.params.environmentId}:${selectedSplitDetail.params.repository}:${selectedSplitDetail.params.number}`
      : null;
  const environments = useAtomValue(forgeEnvironmentsAtom);
  const allProjects = useAtomValue(environmentProjects.projectsAtom);
  const listControls = usePullRequestListControls();
  const [query, setQuery] = useAtom(pullRequestListQueryAtom);
  const searchField = useSearchField();
  const syncedQueryRef = useRef("");
  const replaceQuery = (next: string) => {
    syncedQueryRef.current = next;
    searchField.setText(next);
    setQuery(next);
  };
  // The author picker rewrites the query from its own screen; only `setText` reaches the native field.
  useEffect(() => {
    if (query === syncedQueryRef.current) return;
    syncedQueryRef.current = query;
    searchField.setText(query);
  }, [query, searchField]);

  const environmentId = environments.some(
    (environment) => environment.environmentId === listControls.environmentId,
  )
    ? listControls.environmentId
    : null;
  const controls = withoutScratchProjectScope(listControls.controlsFor(environmentId), allProjects);
  const serving = useMemo(
    () =>
      environments.filter(
        (environment) =>
          environment.pullRequests &&
          (environmentId === null || environment.environmentId === environmentId) &&
          (!controls.projectEnvironmentId ||
            environment.environmentId === controls.projectEnvironmentId),
      ),
    [controls.projectEnvironmentId, environmentId, environments],
  );
  const connectedIds = useMemo(
    () =>
      new Set(serving.filter((environment) => environment.connected).map((e) => e.environmentId)),
    [serving],
  );
  const input = useMemo(() => pullRequestListInput(controls, query), [controls, query]);
  const targets = useMemo(
    () => serving.map((environment) => ({ environmentId: environment.environmentId, input })),
    [input, serving],
  );
  const list = usePullRequestList(targets, environments, pullRequestSortNeedsStats(controls.sort));
  const listing = list.listing;
  const coveredRepositories = useMemo(
    () => pullRequestListCoveredRepositories(list.answeredHeads, allProjects, connectedIds),
    [allProjects, connectedIds, list.answeredHeads],
  );

  const entries = useMemo(
    () =>
      listing === null
        ? []
        : filterPullRequestList(
            listing.entries,
            controls,
            listing.viewers,
            query,
            listing.localSearchHosts,
            connectedIds,
            coveredRepositories,
          ),
    [connectedIds, controls, coveredRepositories, listing, query],
  );

  const items = useMemo(
    () =>
      pullRequestListItems(groupPullRequestList(entries, controls, listing?.viewers ?? {}, query)),
    [controls, entries, listing, query],
  );

  const writable = useAtomValue(
    writableEnvironmentsAtom(JSON.stringify(serving.map((item) => item.environmentId))),
  );
  const offered = useMemo(() => pullRequestRowActions(list.answeredHeads), [list.answeredHeads]);
  const closable = useMemo(
    () =>
      entries.filter(
        (entry) => writable.has(entry.environmentId) && offered(entry).includes("close"),
      ),
    [entries, offered, writable],
  );
  const selection = usePullRequestSelection({
    scope: JSON.stringify([environmentId, controls, query]),
    closable,
    onClose: closePullRequests,
  });
  const { selecting, selectedKeys, start: startSelection, toggle: toggleSelected } = selection;
  const rowActionsContext = useMemo(
    () => ({ offered, startSelection, toggleSelected, refreshList: list.onRefresh }),
    [list.onRefresh, offered, startSelection, toggleSelected],
  );

  // Labels and authors seen in this environment scope stay offered after the rows that carried
  // them filter away, like apps/mobile's known facets.
  const facets = useMemo(() => pullRequestListFacets(listing?.entries ?? []), [listing]);
  const [known, setKnown] = useState({ environmentId, source: listing, ...facets });
  if (known.environmentId !== environmentId || known.source !== listing) {
    const same = known.environmentId === environmentId;
    setKnown({
      environmentId,
      source: listing,
      authors: distinctIgnoringCase([...(same ? known.authors : []), ...facets.authors]).sort(),
      labels: distinctIgnoringCase([...(same ? known.labels : []), ...facets.labels]).sort(),
      labelColors: { ...facets.labelColors, ...(same ? known.labelColors : {}) },
    });
  }
  const shownFacets = known.environmentId === environmentId ? known : facets;

  // Kept while the scope is: once narrowed to a host, the answers name only that one.
  const [knownHosts, setKnownHosts] = useState({
    environmentId,
    source: list.answeredHeads,
    hosts: pullRequestListHosts([], list.answeredHeads),
  });
  if (knownHosts.environmentId !== environmentId || knownHosts.source !== list.answeredHeads) {
    setKnownHosts({
      environmentId,
      source: list.answeredHeads,
      hosts: pullRequestListHosts(
        knownHosts.environmentId === environmentId ? knownHosts.hosts : [],
        list.answeredHeads,
      ),
    });
  }

  const projects = pullRequestProjectChoices(allProjects, {
    environmentId,
    controls,
    environmentLabels: new Map(environments.map((item) => [item.environmentId, item.label])),
    servesPullRequests: (id) =>
      environments.find((environment) => environment.environmentId === id)?.pullRequests === true,
  });
  const filters = usePullRequestListFilters({
    environments: environments
      .filter((environment) => environment.pullRequests)
      .map((environment) => ({ id: environment.environmentId, label: environment.label })),
    environmentId,
    onEnvironmentChange: (next) => {
      void listControls.setEnvironmentId(next);
    },
    value: {
      ...controls,
      filters: pullRequestMenuFilters(parsePullRequestQuery(query).filters, controls.filters),
    },
    hidesAuthor: typedAuthorsConflict(parsePullRequestQuery(query).filters),
    onChange: (next, reset) => {
      const update = applyPullRequestFilterChange(query, controls.filters, next.filters, reset);
      void listControls.setControls(environmentId, { ...next, filters: update.filters });
      if (update.query !== query) replaceQuery(update.query);
    },
    authors: shownFacets.authors,
    labels: shownFacets.labels,
    projects,
    hosts: pullRequestHostChoices(knownHosts.hosts, controls.host),
    onSearch: (kind) =>
      navigation.push("PullRequestFilterSearch", {
        kind,
        environmentId,
        environmentIds: serving.map((environment) => environment.environmentId),
        suggestions: shownFacets[kind],
        labelColors: shownFacets.labelColors,
      }),
  });
  const filtersNode = (
    <PullRequestListFilters
      filters={filters}
      selecting={selecting}
      onToggleSelecting={
        selecting ? selection.cancel : closable.length > 0 ? () => startSelection() : undefined
      }
      savedViewsMenu={
        <SavedViewsChip
          key="saved-views"
          list="pullRequest"
          matches={pullRequestViewMatches}
          scope={{ environmentId, controls, query }}
          suggestedName={
            controls.involvement === "reviewing" ? m(msg("PRs Requesting My Review")) : ""
          }
          onApply={(view) => {
            void listControls.applyView(view);
            replaceQuery(view.query.trim());
          }}
        />
      }
    />
  );

  // Show cached entries immediately even before an environment finishes reconnecting; only show
  // offline or skeleton states when there are no cached entries to display.
  const returning = useAtomValue(appReturningAtom);
  const emptyMessage = useMemo(
    () =>
      environments.length === 0
        ? {
            icon: "arrow.triangle.pull",
            title: m(msg("Connect an environment")),
            detail: m(msg("Add an environment in Settings to browse its pull requests.")),
          }
        : listing === null &&
            (list.waiting || (returning && serving.length > 0 && connectedIds.size === 0))
          ? null
          : serving.length === 0 || (listing === null && connectedIds.size === 0)
            ? {
                icon: "wifi.slash",
                title: m(msg("Environment offline")),
                detail: m(msg("Reconnect to load pull requests that aren't saved on this device.")),
              }
            : listing === null && list.failures.length > 0
              ? {
                  icon: "exclamationmark.triangle",
                  title: m(msg("Couldn't load pull requests")),
                  detail: list.failures.join("\n"),
                }
              : {
                  icon: "arrow.triangle.pull",
                  title: query ? m(msg("No results")) : m(msg("No matching pull requests")),
                  detail: m(
                    msg("Pull requests from the selected environments' projects appear here."),
                  ),
                },
    [
      connectedIds.size,
      environments.length,
      list.failures,
      list.waiting,
      listing,
      m,
      query,
      returning,
      serving.length,
    ],
  );
  // The notices name the projects that could not be read, so an empty list is not "no matches".
  const readFailed = connectedIds.size > 0 && (listing?.errors.length ?? 0) > 0;
  const notices = useMemo(
    () =>
      pullRequestListNotices(
        list.loadMoreError === null && listing !== null ? list.failures : [],
        listing?.errors ?? [],
      ),
    [list.failures, list.loadMoreError, listing],
  );

  const [rows] = useState(() => new ListDataSource<Rows>({ isContentEqualByType: rowContent }));

  // The native List owns its rows outside React; skip no-op snapshots and defer while scrolling.
  useEffect(() => {
    const closableKeys = new Set(selecting ? closable.map(pullRequestSelectionKey) : []);
    const next: Array<ListItem<Rows>> = [
      { type: "filters" as const, key: "filters", data: {} },
      ...notices.map((message) => ({
        type: "notice" as const,
        key: `notice:${message}`,
        data: { message },
      })),
      ...(items.length === 0
        ? emptyMessage === null
          ? FORGE_LIST_SKELETON_ROWS
          : readFailed
            ? []
            : [{ type: "message" as const, key: "message", data: emptyMessage }]
        : items.map((item) =>
            item.type === "group"
              ? {
                  type: "group" as const,
                  key: `group:${item.key}`,
                  data: { label: m(item.label), count: item.count },
                }
              : {
                  type: "pullRequest" as const,
                  key: pullRequestSelectionKey(item.entry),
                  data: {
                    entry: item.entry,
                    selected:
                      selectedPrKey ===
                      `${item.entry.environmentId}:${item.entry.repository}:${item.entry.number}`,
                    picked: !selecting
                      ? null
                      : closableKeys.has(pullRequestSelectionKey(item.entry))
                        ? selectedKeys.has(pullRequestSelectionKey(item.entry))
                        : ("unavailable" as const),
                  },
                },
          )),
      // Filters can hide every row of a loaded page, so the footer follows the unfiltered listing.
      ...((list.hasMore || list.loadMoreError !== null) && listing !== null
        ? [
            {
              type: "more" as const,
              // Each page mounts a new footer, so one still in view asks for the next.
              key: `more:${listing.entries.length}:${list.loadMoreError === null ? "" : "error"}`,
              data: { loading: list.loadingMore, error: list.loadMoreError },
            },
          ]
        : []),
    ];
    const changed =
      rows.itemCount !== next.length ||
      next.some((item, index) => !sameListItem(rows.getItem(index), item));
    if (!changed) return;
    if (rows.itemCount > 0 && isListScrolling()) {
      let cancelled = false;
      void waitForScrollIdle().then(() => {
        if (!cancelled) rows.replaceData(next);
      });
      return () => {
        cancelled = true;
      };
    }
    rows.replaceData(next);
  }, [
    closable,
    emptyMessage,
    items,
    list.hasMore,
    list.loadMoreError,
    list.loadingMore,
    listing,
    m,
    notices,
    rows,
    readFailed,
    selectedKeys,
    selectedPrKey,
    selecting,
  ]);

  const { loadMore, onRefresh, refreshing } = list;
  const loadMoreContext = useMemo(
    () => ({
      loadMore: () => loadMore(false),
      retry: () => loadMore(true),
    }),
    [loadMore],
  );
  const listBottomPadding = useListBottomPadding(24, selection.clearance);
  const pullRequestsList = useMemo(
    () => (
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={86}
        contentPadding={{
          left: insets.left,
          right: insets.right,
          top: 0,
          bottom: listBottomPadding,
        }}
        refreshControl={{ refreshing, onRefresh }}
        layout={{ flex: 1 }}
      />
    ),
    [insets.left, insets.right, listBottomPadding, onRefresh, refreshing, rows],
  );

  const forgeTitle = useForgeListTitle("pulls");
  const splitExpanded = useIsSplitExpanded();
  const inSidebar = splitRole === "sidebar" && splitExpanded;
  return (
    <FiltersBarContext.Provider value={filtersNode}>
      <LoadMoreContext.Provider value={loadMoreContext}>
        <RowActionsContext.Provider value={rowActionsContext}>
          <View
            layout={{ flex: 1 }}
            style={{ background: inSidebar ? theme.drawer : theme.screen }}
          >
            <NavigationBar
              title={forgeTitle}
              railCompose
              search={{
                debounceMs: 180,
                placeholder: m(msg`Search, or ${{ example: "author:me label:bug" }}`),
                onChange: (text) => {
                  const next = text.trim();
                  syncedQueryRef.current = next;
                  setQuery(next);
                },
                field: searchField,
                onSubmit: (text) => {
                  // Clearing the field reports the empty text, which resets the list.
                  if (openPullRequestReference(navigation, text, splitRole))
                    searchField.setText("");
                },
              }}
              {...(Platform.OS === "android"
                ? { filters: { items: filters.more, onSelect: filters.select } }
                : {})}
            />
            {pullRequestsList}
            {selection.bar}
          </View>
        </RowActionsContext.Provider>
      </LoadMoreContext.Provider>
    </FiltersBarContext.Provider>
  );
}
