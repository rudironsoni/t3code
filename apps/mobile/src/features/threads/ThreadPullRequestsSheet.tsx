import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { LegendList } from "@legendapp/list/react-native";
import { useGT, select } from "gt-react-native";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { useMemo } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { ListRow } from "../../components/ui/ListRow";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { SheetPane } from "../../components/ui/SheetPane";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useOpenPullRequest } from "../../native/useOpenPullRequest";
import { useResolvedThreadSelection } from "../../state/use-thread-selection";
import {
  LinkedPullRequestRow,
  linkedPullRequestKey,
  useLinkedPullRequestLines,
} from "./LinkedPullRequestList";
import { useLinkedPullRequestActions } from "./useLinkedPullRequestActions";

export function ThreadPullRequestsSheet(
  props: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }> & {
    /** The phone's Links tab: a full page that also lists the thread's linked issues. */
    readonly presentation?: "sheet" | "inspector";
  },
) {
  const isInspector = props.presentation === "inspector";
  const navigation = useNavigation();
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { selectedThread, selectedThreadProject, selectedEnvironmentRuntime } =
    useResolvedThreadSelection(props.route.params);
  const lines = useLinkedPullRequestLines(selectedThread, selectedEnvironmentRuntime);
  const openCount = useMemo(
    () =>
      lines.filter((line) => line.link.snapshot === null || line.link.snapshot.state === "open")
        .length,
    [lines],
  );
  const openPullRequest = useOpenPullRequest({
    context: selectedThread ?? undefined,
  });
  const actions = useLinkedPullRequestActions({
    thread: selectedThread,
    project: selectedThreadProject,
    runtime: selectedEnvironmentRuntime,
  });
  const rowInputs = { lines, actions };
  const issues = isInspector ? (selectedThread?.issues ?? []) : [];
  const openIssue = (issue: (typeof issues)[number]) => {
    if (!selectedThread) return;
    navigation.dispatch(
      StackActions.push("Issue", {
        environmentId: String(selectedThread.environmentId),
        projectId: String(issue.projectId),
        tracker: issue.tracker,
        host: issue.host,
        scope: issue.scope,
        issueKey: issue.key,
      }),
    );
  };
  const term = changeRequestTermKind(actions.terminology);
  const title = gt`${select(
    { term },
    {
      mr: "Linked merge requests",
      cr: "Linked change requests",
      other: "Linked pull requests",
    },
  )}`;

  const content = (
    <View className="flex-1 bg-screen">
      {/* oxlint-disable-next-line t3code/require-registered-list-scroll -- Registered in the inspector; sheets keep their own header handling. */}
      <LegendList
        {...(isInspector ? { renderScrollComponent: NativeScrollView } : {})}
        data={lines}
        keyExtractor={linkedPullRequestKey}
        extraData={rowInputs}
        renderItem={({ item, index }) => (
          <LinkedPullRequestRow
            line={item}
            separator={index < lines.length - 1}
            surfaceClassName="text-screen"
            openPullRequest={openPullRequest}
            actions={actions}
          />
        )}
        estimatedItemSize={88}
        recycleItems
        alwaysBounceVertical
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 8,
        }}
        ListHeaderComponent={
          lines.length > 0 ? (
            <Text className="px-4 pt-2 pb-1 text-xs text-foreground-muted">
              {gt`${{ open: openCount }} open · ${{ linked: lines.length }} linked`}
            </Text>
          ) : null
        }
        ListFooterComponent={
          issues.length > 0 ? (
            <View className="pt-4">
              <Text className="px-4 pb-1 text-xs text-foreground-muted">{gt`Issues`}</Text>
              <View className="overflow-hidden rounded-xl">
                {issues.map((issue) => (
                  <ListRow
                    key={`${issue.tracker}:${issue.host}:${issue.scope}:${issue.key}`}
                    icon="circle.inset.filled"
                    label={issue.title}
                    description={issue.displayKey}
                    onPress={() => openIssue(issue)}
                  />
                ))}
              </View>
            </View>
          ) : null
        }
        ListEmptyComponent={
          issues.length > 0 ? null : (
            <Text className="pt-6 text-center text-sm text-foreground-muted">
              {gt`${select(
                { term },
                {
                  mr: "No linked merge requests.",
                  cr: "No linked change requests.",
                  other: "No linked pull requests.",
                },
              )}`}
            </Text>
          )
        }
      />
    </View>
  );

  const linkAction = actions.canLink
    ? {
        accessibilityLabel: gt`${select(
          { term },
          {
            mr: "Link merge request",
            cr: "Link change request",
            other: "Link pull request",
          },
        )}`,
        icon: "link.badge.plus" as const,
        onPress: actions.promptLink,
      }
    : undefined;

  if (isInspector) {
    return (
      <SheetPane surface="screen">
        <AppBar title={gt`Links`} actions={linkAction ? [linkAction] : undefined} />
        <ScreenContent>{content}</ScreenContent>
      </SheetPane>
    );
  }

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={title}
        onClose={() => navigation.goBack()}
        actions={linkAction ? [linkAction] : undefined}
      />
      <ScreenContent>{content}</ScreenContent>
    </View>
  );
}
