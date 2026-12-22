import { LegendList } from "@legendapp/list/react-native";
import type { StaticScreenProps } from "@react-navigation/native";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { filterSearchableThreads } from "@t3tools/client-runtime/state/thread-search";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  threadLinkCandidates,
  threadLinkMatcher,
  threadLinkPickerNotice,
} from "@t3tools/client-runtime/thread-link-picker";
import { T, useGT, Var } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { SelectionRow } from "../../components/ui/SelectionRow";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useDestinationThreadShells, useProjects } from "../../state/entities";
import { composerPullRequests } from "../../state/pull-requests";
import { useThreadSearch } from "../../state/queries";
import { useEnvironmentQuery } from "../../state/query";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { PullRequestSearchSheet } from "./PullRequestSearchSheet";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { usePullRequestLinking } from "./usePullRequestLinking";

/** The threads a change request can be linked to; a tap links or unlinks one. */
export function PullRequestThreadsScreen({ route }: StaticScreenProps<PullRequestParams>) {
  const gt = useGT();
  const params = route.params;
  const detail = useEnvironmentQuery(composerPullRequests.detail(pullRequestTarget(params)));
  const linking = usePullRequestLinking(params, detail.data?.url ?? params.initialSummary?.url);
  const { environmentId } = linking;
  const threads = filterSearchableThreads(useDestinationThreadShells());
  const projects = useProjects();
  const environments = useWorkspaceEnvironments();
  const environmentLabel =
    environments.find((environment) => environment.environmentId === environmentId)
      ?.environmentLabel ?? gt`this environment`;
  const [query, setQuery] = useState("");
  // Mounts older settled threads matching the query, which shells may leave out.
  const localSearch = useThreadSearch([environmentId], query, { titlesOnly: true });
  const otherSearch = useThreadSearch(
    environments.flatMap((environment) =>
      environment.environmentId !== environmentId && environment.connectionState === "connected"
        ? [environment.environmentId]
        : [],
    ),
    query,
    { titlesOnly: true },
  );
  const projectNames = new Map(
    projects.map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project.title,
    ]),
  );
  const projectNameFor = (thread: EnvironmentThreadShell) =>
    projectNames.get(scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)));
  const matches = threadLinkMatcher(query);
  const { candidates, matchesElsewhere } = threadLinkCandidates(threads, environmentId, (thread) =>
    matches(`${thread.title} ${projectNameFor(thread) ?? ""}`),
  );
  const notice = threadLinkPickerNotice({
    localPending: localSearch.isPending,
    localFailed: localSearch.failed,
    otherPending: otherSearch.isPending,
    matchesElsewhere,
  });
  return (
    <PullRequestSearchSheet
      title={gt`Linked threads`}
      placeholder={gt`Search threads or projects...`}
      closeAccessibilityLabel={gt`Close linked threads`}
      clearAccessibilityLabel={gt`Clear thread search`}
      query={query}
      onQueryChange={setQuery}
    >
      {({ paddingBottom }) => (
        <LegendList
          renderScrollComponent={NativeScrollView}
          data={candidates}
          keyExtractor={(thread) => thread.id}
          extraData={linking}
          estimatedItemSize={64}
          recycleItems
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom }}
          renderItem={({ item, index }) => {
            const linked = linking.isLinked(item);
            const project = projectNameFor(item);
            return (
              <SelectionRow
                title={item.title || gt`Untitled thread`}
                {...(project ? { subtitle: project } : {})}
                role="checkbox"
                selected={linked}
                disabled={!linking.available || linking.pending !== null}
                isFirst={index === 0}
                isLast={index === candidates.length - 1}
                onPress={() => void linking.setLinked(item.id, !linked)}
              />
            );
          }}
          ListEmptyComponent={
            <View className="px-3 py-6">
              <Text className="text-center text-sm text-foreground-muted">
                {notice === "searching" ? (
                  gt`Searching…`
                ) : notice === "failed" ? (
                  gt`Search failed`
                ) : notice === "none" ? (
                  <T>No active threads found.</T>
                ) : query.trim() === "" ? (
                  <T>
                    No active threads on <Var>{environmentLabel}</Var>. Threads on other
                    environments can't be linked here.
                  </T>
                ) : (
                  <T>
                    No matching active threads on <Var>{environmentLabel}</Var>. Threads on other
                    environments can't be linked here.
                  </T>
                )}
              </Text>
            </View>
          }
        />
      )}
    </PullRequestSearchSheet>
  );
}
