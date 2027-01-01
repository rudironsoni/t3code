import {
  EMPTY_PULL_REQUEST_DIFF_FOLDS,
  foldAllPullRequestDiffs,
  isFileDiffCollapsed,
  withFileDiffFold,
  withPullRequestDiffFold,
  type DiffFoldOverride,
} from "@t3tools/client-runtime/pull-request-diff-fold";
import {
  parsePullRequestAnchor,
  pullRequestDiffPathMatches,
  pullRequestLinkCommit,
  resolvePullRequestAnchorRange,
} from "@t3tools/shared/pullRequestAnchor";
import { T, useGT, useMessages, useLocale, plural, part, select } from "gt-react-native";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { guideFocusedRows } from "@t3tools/client-runtime/review-guide-tour";
import { Button } from "../../components/ui/Button";
import { usePullRequestReviewDraft } from "./usePullRequestReviewDraft";
import { usePullRequestFilesViewed } from "./usePullRequestFilesViewed";
import { usePullRequestPermissions } from "./usePullRequestPermissions";
import { annotatePullRequestDiff, reviewLinesAnchor } from "./pullRequestDiffComments";
import { usePullRequestFileFilter } from "./usePullRequestFileFilter";
import {
  handlePullRequestDiffDebugEvent,
  pullRequestDiffInitialPosition,
} from "./pullRequestDiffDebug";
import { PullRequestDiffFindBar, usePullRequestDiffFind } from "./PullRequestDiffFind";
import { usePullRequestDiffContext } from "./usePullRequestDiffContext";
import { usePullRequestDiffPreferences } from "./usePullRequestDiffPreferences";
import { usePullRequestDiffHighlightFiles } from "./usePullRequestDiffHighlightFiles";
import { isTestChangedFile } from "@t3tools/shared/changedFileKind";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type StaticScreenProps,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { pullRequestDiffSectionTitle } from "@t3tools/client-runtime/pull-request-handoff";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { clearTappedReviewLine } from "../review/reviewCommentSelection";
import {
  pullRequestReviewKey,
  reviewDraftReplacement,
} from "@t3tools/client-runtime/pull-request-review-drafts";
import { use, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText as Text } from "../../components/ui/AppText";
import { AppBar, type AppBarMenu } from "../../components/ui/AppBar";
import { useContentTopInset } from "../../components/ui/useBarInset";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { diffFilesCollapsedAtom } from "../../state/diff-preferences";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import {
  resolveNativeReviewDiffView,
  type NativeReviewDiffViewHandle,
  type NativeReviewDiffViewProps,
} from "../diffs/nativeReviewDiffSurface";
import {
  getCachedNativeReviewDiffData,
  NATIVE_REVIEW_DIFF_CONTENT_WIDTH,
} from "../review/nativeReviewDiffAdapter";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { useAppearanceCodeSurface } from "../settings/appearance/useAppearanceCodeSurface";
import { useNativeReviewDiffBridge } from "../review/useNativeReviewDiffBridge";
import { usePullRequestControls } from "./PullRequestControls";
import {
  pullRequestTarget as requestTarget,
  usePullRequestDiff,
  usePullRequestDiffEntry,
  type PullRequestFileParams,
} from "./usePullRequestDiff";
import { PullRequestReadStatus } from "./PullRequestPresentation";
import { selectedLinesContext, usePullRequestLineSelection } from "./usePullRequestLineSelection";
import { usePullRequestHandoffs } from "./usePullRequestHandoffs";
import { subscribePullRequestFileJump } from "./pullRequestFileJump";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { usePullRequestToolbarHeight } from "./usePullRequestToolbarHeight";

type PullRequestFileRouteProps = StaticScreenProps<PullRequestFileParams>;

export function PullRequestFileRouteScreen(props: PullRequestFileRouteProps) {
  const navigation =
    useNavigation<NativeStackNavigationProp<ReactNavigation.RootParamList, "PullRequestFile">>();
  const ready = usePullRequestDiffEntry(navigation);
  const gt = useGT();
  if (ready) return <PullRequestFileRouteContent {...props} />;
  const title = props.route.params.commit ? gt`Commit changes` : gt`Changes`;
  return (
    <View className="flex-1 bg-screen">
      <AppBar title={title} onBack={() => navigation.goBack()} />
      <View className="flex-1 items-center justify-center">
        <AppActivityIndicator accessibilityLabel={gt`Loading changes`} />
      </View>
    </View>
  );
}

function PullRequestFileRouteContent({ route }: PullRequestFileRouteProps) {
  const navigation = useNavigation();
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  const contentTopInset = useContentTopInset();
  const [measuredToolbarHeight, setToolbarHeight] = usePullRequestToolbarHeight(insets.bottom);
  const commit = route.params.commit;
  const detail = useEnvironmentQuery(composerPullRequests.detail(requestTarget(route.params)));
  const terminology = sourceControlClients.get(
    (detail.data ?? route.params.initialSummary)?.provider,
  ).changeRequest;
  const result = usePullRequestDiff(route.params, terminology);
  // Other screens open files with the link's params spread in; only the link's own entry follows it.
  const linkAnchor =
    route.params.path === "" &&
    (route.params.commit ?? null) === pullRequestLinkCommit(route.params.navigationUrl)
      ? parsePullRequestAnchor(route.params.navigationUrl)
      : null;
  const linkPath =
    linkAnchor?.kind === "diff" && result.parsed.kind === "files"
      ? result.parsed.files.find((file) => pullRequestDiffPathMatches(linkAnchor.digest, file.path))
          ?.path
      : undefined;
  const viewed = usePullRequestFilesViewed(route.params, commit ? null : detail.data);
  const registry = use(RegistryContext);
  const reviewDraft = usePullRequestReviewDraft(route.params);
  const [pickedPath, setJumpPath] = useState<string | null>(null);
  const filter = usePullRequestFileFilter(
    result.parsed,
    viewed,
    linkPath ?? (route.params.path || undefined),
    [
      route.params.path,
      ...reviewDraft.draft.comments.map((comment) => comment.path),
      ...(pickedPath ? [pickedPath] : []),
    ],
  );
  const { refresh: refreshDetail } = detail;
  useFocusEffect(refreshDetail);
  const { loadMore } = result;
  const view = usePullRequestDiffPreferences();
  const { ignoreWhitespace } = view;
  const context = usePullRequestDiffContext(filter.parsed);
  const { parsed } = context;
  const [commitViewedPaths, setCommitViewedPaths] = useState<ReadonlySet<string>>(() => new Set());
  const permissions = usePullRequestPermissions(route.params, detail.data);
  const scopeKey = pullRequestReviewKey(route.params);
  const [diffHead, setDiffHead] = useState({ scopeKey, sha: detail.data?.headSha ?? null });
  if (diffHead.scopeKey !== scopeKey || (!diffHead.sha && detail.data?.headSha))
    setDiffHead({ scopeKey, sha: detail.data?.headSha ?? null });
  const staleDiff = Boolean(
    !commit && diffHead.sha && detail.data?.headSha && diffHead.sha !== detail.data.headSha,
  );
  const canCommentOnDiff =
    permissions.canInlineComment &&
    !commit &&
    !staleDiff &&
    !detail.isPending &&
    !result.isPending &&
    !result.withheldRefetching &&
    !result.error;
  const activity = useEnvironmentQuery(composerPullRequests.activity(requestTarget(route.params)));
  const locale = useLocale();
  const baseData = useMemo(
    () => getCachedNativeReviewDiffData({ parsedDiff: parsed, locale, resolve: messages }),
    [parsed, locale, messages],
  );
  const highlightFiles = usePullRequestDiffHighlightFiles(
    route.params,
    filter.parsed,
    baseData.files,
  );
  const data = useMemo(
    () =>
      annotatePullRequestDiff(
        { ...baseData, files: highlightFiles },
        staleDiff || commit ? [] : (activity.data?.reviewThreads ?? []),
        commit ? [] : reviewDraft.draft.comments,
        diffHead.sha ?? undefined,
        messages,
      ),
    [
      baseData,
      highlightFiles,
      staleDiff,
      commit,
      activity.data?.reviewThreads,
      reviewDraft.draft.comments,
      diffHead.sha,
      messages,
    ],
  );
  const viewedIds = data.files
    .filter((file) => (commit ? commitViewedPaths.has(file.path) : viewed.isViewed(file.path)))
    .map((file) => file.id);
  const sectionTitle = pullRequestDiffSectionTitle({
    number: route.params.number,
    commit,
    outdatedHeadSha: staleDiff ? diffHead.sha : null,
  });
  const selection = usePullRequestLineSelection({
    section: {
      sectionId: `pull-request:${route.params.number}${commit ? `:${commit}` : ""}`,
      sectionTitle,
    },
    headSha: diffHead.sha,
    data: baseData,
  });
  useFocusEffect(clearTappedReviewLine);
  const agent = usePullRequestHandoffs(route.params, detail.data);
  const selectedLines = selection.target;
  const selectedRow = data.rows.find((row) => row.id === selection.rowIds[0]);
  const selectedFile = data.files.find((file) => file.id === selectedRow?.fileId);
  const { draftId: replacingDraftId, resetOnReload } = reviewDraftReplacement(
    reviewDraft.draft,
    reviewDraft.ready ? diffHead.sha : null,
    route.params.replacingDraftId,
  );
  const lineAnchor = (fileId: string | undefined, lines: typeof selection.lines) => {
    if (!canCommentOnDiff) return null;
    const file =
      parsed.kind === "files" ? parsed.files.find((entry) => entry.id === fileId) : undefined;
    return reviewLinesAnchor(file, lines, detail.data?.capabilities.review.rangeComment === true);
  };
  const commentOnLines = (fileId: string | undefined, lines: typeof selection.lines) => {
    const file =
      parsed.kind === "files" ? parsed.files.find((entry) => entry.id === fileId) : undefined;
    const anchor = lineAnchor(fileId, lines);
    if (!file || !anchor || !diffHead.sha) return false;
    navigation.navigate("PullRequestInlineComment", {
      ...route.params,
      ...(replacingDraftId ? { draftId: replacingDraftId } : {}),
      path: file.path,
      ...(file.previousPath ? { oldPath: file.previousPath } : {}),
      ...anchor,
      headSha: diffHead.sha,
      code: lines.map((line) => line.content).join("\n"),
    });
    return true;
  };
  const selectedAnchor = selectedFile ? lineAnchor(selectedFile.id, selection.lines) : null;
  const jumpPath = pickedPath ?? linkPath ?? route.params.path;
  const requestedFile =
    result.parsed.kind === "files"
      ? result.parsed.files.find((file) => file.path === jumpPath)
      : undefined;
  const targetFile =
    data.files.find((file) => file.path === jumpPath) ??
    (linkAnchor?.kind === "diff" && !linkPath
      ? undefined
      : !jumpPath || requestedFile
        ? data.files[0]
        : undefined);
  const linkRange = pickedPath === null && linkAnchor?.kind === "diff" ? linkAnchor.range : null;
  const range =
    linkRange &&
    resolvePullRequestAnchorRange(linkRange, (line) =>
      data.rows.some(
        (row) =>
          row.fileId === targetFile?.id && row.change === "delete" && row.oldLineNumber === line,
      ),
    );
  const focus =
    // The lines belong to the file they came with, not to one picked later.
    (jumpPath === route.params.path ? route.params.focus : undefined) ??
    (range
      ? {
          side: range.side === "left" ? ("old" as const) : ("new" as const),
          start: range.start,
          end: range.end,
          endSide: range.endSide === "left" ? ("old" as const) : ("new" as const),
        }
      : undefined);
  const focusedRows = guideFocusedRows(data.rows, targetFile?.id, focus);
  const [folds, setFolds] = useState(EMPTY_PULL_REQUEST_DIFF_FOLDS);
  const [foldScope, setFoldScope] = useState(`${scopeKey}:${commit ?? "all"}`);
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  if (foldScope !== `${scopeKey}:${commit ?? "all"}`) {
    setFoldScope(`${scopeKey}:${commit ?? "all"}`);
    setFolds(EMPTY_PULL_REQUEST_DIFF_FOLDS);
    setRevealedPath(null);
  }
  const foldFile = (id: string, collapsed: boolean | undefined) => {
    const path = data.files.find((file) => file.id === id)?.path;
    if (path === undefined) return;
    setFolds((current) =>
      withPullRequestDiffFold(current, isTestChangedFile(path), (choices) =>
        withFileDiffFold(choices, path, collapsed),
      ),
    );
  };
  const requested = jumpPath ? data.files.find((file) => file.path === jumpPath) : undefined;
  // A linked file must stay open if its Viewed response arrives after the first native draw.
  if ((requested?.path ?? null) !== revealedPath) {
    setRevealedPath(requested?.path ?? null);
    if (requested) foldFile(requested.id, false);
  }
  const startsFolded = useAtomValue(diffFilesCollapsedAtom) ? "folded" : null;
  const viewedIdSet = new Set(viewedIds);
  const collapsedIds = data.files
    .filter((file) => {
      const group = isTestChangedFile(file.path) ? folds.test : folds.source;
      return isFileDiffCollapsed(
        file.path,
        group.override ?? startsFolded,
        group.choices,
        viewedIdSet.has(file.id),
      );
    })
    .map((file) => file.id);
  // Native scrolls to its first row again when that index changes, and iOS also when a page of files
  // arrives, so it is dropped once the reader scrolls, folds or marks a file, or once iOS has shown
  // it. Android keeps it until then: a late Viewed answer folds files above and moves the line.
  const [focusShown, setFocusShown] = useState(false);
  const [visibleFileId, setVisibleFileId] = useState<string | null>(null);
  const nativeView = useRef<NativeReviewDiffViewHandle>(null);
  // The filters the current jump was made under. Hiding or showing files replaces the rows,
  // so a jump made under other filters has to run again. Native applies the entry
  // destination before its first viewport, so the first one counts as made.
  const filterChoice = {
    hideTestFiles: filter.hideTestFiles,
    hideViewedFiles: filter.hideViewedFiles,
    ignoreWhitespace,
    layout: view.layout,
  };
  const jumpedUnder = useRef<typeof filterChoice | null>(targetFile ? filterChoice : null);
  const hasTestFiles =
    result.parsed.kind === "files" &&
    result.parsed.files.some((file) => isTestChangedFile(file.path));
  const jumpStarted = () =>
    jumpedUnder.current !== null &&
    jumpedUnder.current.ignoreWhitespace === ignoreWhitespace &&
    jumpedUnder.current.layout === view.layout &&
    (!hasTestFiles || jumpedUnder.current.hideTestFiles === filter.hideTestFiles) &&
    (!filter.viewedCount || jumpedUnder.current.hideViewedFiles === filter.hideViewedFiles);
  const scrollToFile = (fileId: string) => {
    if (!nativeView.current) return;
    jumpedUnder.current = filterChoice;
    void nativeView.current.scrollToFile(fileId, false).catch(() => {
      jumpedUnder.current = null;
    });
  };
  const routeKey = useRoute().key;
  const jumpToFile = useEffectEvent((path: string) => {
    setJumpPath(path);
    setFocusShown(true);
    selection.clear();
    jumpedUnder.current = null;
    const file = data.files.find((entry) => entry.path === path);
    if (!file) return;
    foldFile(file.id, false);
    scrollToFile(file.id);
  });
  // Subscribed for the whole screen, so a pick made while the diff is still loading is kept for
  // the first draw.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to pull request file jump requests for the screen's lifetime
  useEffect(() => subscribePullRequestFileJump(routeKey, (path) => jumpToFile(path)), [routeKey]);
  const { nativeReviewDiffStyle } = useAppearanceCodeSurface();
  const { themeAppearance, appearance, setCodeWordBreak } = useAppearancePreferences();
  const bridge = useNativeReviewDiffBridge({
    threadKey: null,
    sectionId: `pull-request:${route.params.repository}:${route.params.number}:${commit ?? "all"}`,
    diff: result.patch,
    data,
    collapsedFileIds: collapsedIds,
    viewedFileIds: viewedIds,
    selectedRowIds: selection.rowIds.length ? selection.rowIds : focusedRows.map((row) => row.id),
    canHighlight: true,
    layout: view.layout,
  });
  const focusedRowId = focusedRows[0]?.id;
  // Android counts only the rows it draws, iOS every row.
  const countedRows =
    Platform.OS === "android" && focusedRowId
      ? bridge.rows.filter((row) => row.kind === "file" || !collapsedIds.includes(row.fileId ?? ""))
      : bridge.rows;
  const focusIndex = focusedRowId
    ? countedRows.findIndex(
        (row) => row.id === focusedRowId || row.sides?.some((side) => side?.id === focusedRowId),
      )
    : -1;
  const find = usePullRequestDiffFind(data.rows, ({ rowId, fileId, start }) => {
    setFocusShown(true);
    if (fileId && collapsedIds.includes(fileId)) foldFile(fileId, false);
    jumpedUnder.current = filterChoice;
    void nativeView.current?.scrollToRow(rowId, start, false).catch(() => undefined);
  });
  const [NativeDiffView] = useState(() => resolveNativeReviewDiffView());
  // A search covers the whole change, so it reads the files still to come.
  const needsNextPage = !targetFile || find.query !== "";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- requests the next page of the paged diff query until the jump target file has loaded, and every page during a search
  useEffect(() => {
    if (needsNextPage) loadMore();
  }, [needsNextPage, loadMore]);
  const lastFileRowIndex = bridge.rows.findLastIndex((row) => row.kind === "file");
  const lastFileId = bridge.rows[lastFileRowIndex]?.fileId;
  const lastShownRowIndex =
    lastFileId && collapsedIds.includes(lastFileId) ? lastFileRowIndex : bridge.rows.length - 1;
  const onDebug: NonNullable<NativeReviewDiffViewProps["onDebug"]> = (event) =>
    handlePullRequestDiffDebugEvent(event, {
      rowCount: bridge.rows.length,
      lastShownRowIndex,
      targetFileId: targetFile?.id,
      focusIndex: focusShown ? -1 : focusIndex,
      isIos: Platform.OS === "ios",
      nativeView,
      jumpStarted,
      setJumpStarted: (started) => {
        jumpedUnder.current = started ? filterChoice : null;
      },
      onDebug: bridge.onDebug,
      loadMore,
    });
  const onToggleFile: NonNullable<NativeReviewDiffViewProps["onToggleFile"]> = (event) => {
    const id = event.nativeEvent.fileId;
    if (!id) return;
    setFocusShown(true);
    foldFile(id, !collapsedIds.includes(id));
  };
  const visibleFile = data.files.find((file) => file.id === visibleFileId) ?? targetFile;
  const keepVisiblePath = () => setJumpPath(visibleFile?.path ?? route.params.path);
  const keepVisibleFile = () => {
    keepVisiblePath();
    selection.clear();
  };
  const chooseLayout = (layout: typeof view.layout) => {
    if (layout === view.layout) return;
    keepVisiblePath();
    view.chooseLayout(layout);
  };
  const toggleTestFiles = () => {
    keepVisibleFile();
    filter.toggle();
  };
  const toggleViewedFiles = () => {
    keepVisibleFile();
    filter.toggleViewedFiles();
  };
  const toggleWhitespace = () => {
    keepVisibleFile();
    view.toggleIgnoreWhitespace();
  };
  const foldAll = (override: NonNullable<DiffFoldOverride>) => {
    keepVisibleFile();
    setFocusShown(true);
    setFolds((current) =>
      foldAllPullRequestDiffs(
        current,
        override,
        filter.hideTestFiles
          ? {
              shownKeys: data.files
                .filter((file) => isTestChangedFile(file.path))
                .map((file) => file.path),
            }
          : null,
      ),
    );
  };
  const title = commit ? gt`Commit changes` : gt`Changes`;
  const reportedFileCount =
    filter.hideTestFiles || filter.hiddenViewedCount
      ? undefined
      : commit
        ? activity.data?.commits.find((entry) => entry.oid === commit)?.changedFiles
        : detail.data?.changedFiles;
  const seekingFile = !targetFile && result.nextCursor !== null;
  const loadingDiff = (result.isPending && !data.rows.length) || (seekingFile && !result.error);
  const diffMenu: AppBarMenu = {
    title: gt`Diff options`,
    icon: "ellipsis",
    items: [
      ...(selectedAnchor
        ? [
            {
              id: "comment",
              title: replacingDraftId ? gt`Move draft to this line` : gt`Add review comment`,
              icon: "bubble.left",
              onPress: () => void commentOnLines(selectedFile?.id, selection.lines),
            },
          ]
        : []),
      ...(selection.lines.length
        ? [
            {
              id: "copy",
              title: selection.lines.length === 1 ? gt`Copy line` : gt`Copy lines`,
              icon: "doc.on.doc",
              onPress: () =>
                copyTextWithHaptic(selection.lines.map((line) => line.content).join("\n"), {
                  target: "diff line",
                }),
            },
          ]
        : []),
      ...(permissions.verdicts.length
        ? [
            {
              id: "submit-review",
              title: gt`Submit review`,
              icon: "text.bubble",
              onPress: () =>
                navigation.navigate("PullRequestReview", {
                  ...route.params,
                  mode: "review",
                  reviewedHeadSha: diffHead.sha ?? undefined,
                }),
            },
          ]
        : []),
      ...(permissions.canComment
        ? [
            {
              id: "comment-on-pr",
              title: gt`Add comment`,
              icon: "plus.bubble",
              onPress: () =>
                navigation.navigate("PullRequestReview", {
                  ...route.params,
                  mode: "comment",
                }),
            },
          ]
        : []),
      ...(find.supported && data.rows.length
        ? [
            {
              id: "find",
              title: gt`Find in diff`,
              icon: "magnifyingglass",
              onPress: find.open,
            },
          ]
        : []),
      {
        id: "word-wrap",
        title: gt`Word wrap`,
        icon: "text.alignleft",
        selected: appearance.codeWordBreak,
        onPress: () => setCodeWordBreak(!appearance.codeWordBreak),
      },
      {
        id: "hide-whitespace",
        title: gt`Hide whitespace changes`,
        icon: "text.word.spacing",
        selected: ignoreWhitespace,
        onPress: toggleWhitespace,
      },
      ...(view.canSplit
        ? [
            {
              id: "diff-layout",
              title: gt`Diff layout`,
              icon: "square.split.2x1",
              items: [
                {
                  id: "diff-layout-stacked",
                  title: gt({ context: "diff layout" })`Stacked`,
                  selected: view.layout === "stacked",
                  onPress: () => chooseLayout("stacked"),
                },
                {
                  id: "diff-layout-split",
                  title: gt({ context: "diff layout" })`Split`,
                  selected: view.layout === "split",
                  onPress: () => chooseLayout("split"),
                },
              ],
            },
          ]
        : []),
      {
        id: "hide-tests",
        title: gt`Hide test files`,
        icon: "line.3.horizontal.decrease",
        selected: filter.hideTestFiles,
        onPress: toggleTestFiles,
      },
      ...(filter.canHideViewedFiles
        ? [
            {
              id: "hide-viewed",
              title: gt`Hide viewed files`,
              icon: "eye.slash",
              selected: filter.hideViewedFiles,
              onPress: toggleViewedFiles,
            },
          ]
        : []),
      ...(data.files.length > 1
        ? [
            {
              id: "expand-files",
              title: gt`Expand all files`,
              icon: "arrow.up.left.and.arrow.down.right",
              onPress: () => foldAll("expanded"),
            },
            {
              id: "collapse-files",
              title: gt`Collapse all files`,
              icon: "arrow.down.right.and.arrow.up.left",
              onPress: () => foldAll("folded"),
            },
          ]
        : []),
    ],
  };
  const controls = usePullRequestControls({
    pr: detail.data,
    params: route.params,
    reviewedHeadSha: diffHead.sha ?? undefined,
    filePath: visibleFile?.path,
    menu: diffMenu,
    onOpenFiles: () => navigation.navigate("PullRequestFiles", route.params),
    onHeightChange: setToolbarHeight,
    selection:
      selection.ranging && selectedLines
        ? {
            lineCount: selection.lines.length,
            onClear: selection.clear,
            onAskAgent: agent.available
              ? () =>
                  navigation.navigate("PullRequestAskAgent", {
                    ...route.params,
                    comment: selectedLinesContext({ ...selectedLines, sectionTitle }),
                  })
              : undefined,
            onComment: selectedAnchor
              ? () => void commentOnLines(selectedFile?.id, selection.lines)
              : undefined,
          }
        : null,
  });
  const toolbarHeight = controls.compact ? insets.bottom : measuredToolbarHeight;
  const topBar = staleDiff || find.active;
  return (
    <View className="flex-1 android:bg-header ios:bg-screen">
      <AppBar
        title={title}
        subtitle={`${commit ? commit.slice(0, 7) : `#${route.params.number}`} · ${gt`${plural(
          { count: Math.max(reportedFileCount ?? 0, data.files.length) },
          {
            one: part`${{ count: Math.max(reportedFileCount ?? 0, data.files.length) }} file`,
            other: part`${{ count: Math.max(reportedFileCount ?? 0, data.files.length) }} files`,
          },
        )}`}${
          filter.hideTestFiles && filter.hiddenCount
            ? ` · ${gt`${plural(
                { count: filter.hiddenCount },
                {
                  one: part`${{ count: filter.hiddenCount }} test hidden`,
                  other: part`${{ count: filter.hiddenCount }} tests hidden`,
                },
              )}`}`
            : ""
        }${
          filter.hiddenViewedCount
            ? ` · ${gt`${plural(
                { count: filter.hiddenViewedCount },
                {
                  one: part`${{ count: filter.hiddenViewedCount }} viewed hidden`,
                  other: part`${{ count: filter.hiddenViewedCount }} viewed hidden`,
                },
              )}`}`
            : ""
        }`}
        onBack={() => navigation.goBack()}
        {...controls.bar}
      />
      {replacingDraftId ? (
        <Text className="px-4 py-2 text-xs text-foreground-muted">
          <T>Select a current line, then choose “Move draft to this line” from its menu.</T>
        </Text>
      ) : null}
      {viewed.error ? (
        <Text className="px-4 py-2 text-xs text-danger-foreground">{viewed.error}</Text>
      ) : null}
      {topBar ? <View style={{ height: contentTopInset }} /> : null}
      {find.active ? (
        <PullRequestDiffFindBar
          find={find}
          visibleFileId={visibleFile?.id}
          loading={result.nextCursor !== null && !result.error}
        />
      ) : null}
      {staleDiff ? (
        <View className="flex-row items-center gap-2 px-4 py-2">
          <Text className="min-w-0 flex-1 text-xs text-foreground-muted">
            <T>The branch changed. Reload before adding line comments.</T>
          </Text>
          <Button
            label={gt`Reload changes`}
            onPress={() => {
              if (resetOnReload) navigation.setParams(resetOnReload);
              const target = requestTarget(route.params);
              // The host keeps answers from before the push, viewed marks among them.
              void runAtomCommand(
                registry,
                composerPullRequests.invalidate,
                { environmentId: target.environmentId, input: { reference: target.input } },
                { reportFailure: false },
              ).finally(() => {
                result.refresh();
                registry.refresh(composerPullRequests.filesViewed(target));
                // Set with the diff refresh, not before it: until then the old rows are on screen
                // and must stay stale so a line comment cannot anchor to them under the new head.
                const head = AsyncResult.getOrElse(
                  registry.get(composerPullRequests.detail(target)),
                  () => null,
                )?.headSha;
                setDiffHead({ scopeKey, sha: head ?? null });
                jumpedUnder.current = null;
                selection.clear();
                setFolds(EMPTY_PULL_REQUEST_DIFF_FOLDS);
              });
            }}
          />
        </View>
      ) : null}
      <ScreenContent>
        {/* Ends the diff at the keyboard, so a found line scrolls to where it can be seen. */}
        <KeyboardAvoidingView
          automaticOffset
          behavior="padding"
          className="flex-1"
          collapsable={false}
          onLayout={(event) => view.measure(event.nativeEvent.layout.width, keepVisiblePath)}
        >
          {loadingDiff || result.error ? (
            <View style={{ paddingTop: topBar ? 0 : contentTopInset }}>
              <PullRequestReadStatus
                pending={loadingDiff}
                error={result.error}
                terminology={terminology}
              />
            </View>
          ) : null}
          {NativeDiffView && data.rows.length && !seekingFile ? (
            <View
              className="flex-1"
              collapsable={false}
              onTouchMove={() => {
                if (focusIndex >= 0) setFocusShown(true);
              }}
            >
              {view.layoutReady ? (
                <NativeDiffView
                  {...pullRequestDiffInitialPosition(targetFile?.id, focusIndex)}
                  {...(focusShown ? { initialRowIndex: -1 } : {})}
                  nativeViewRef={nativeView}
                  refreshing={result.refreshing}
                  onPullToRefresh={result.onPullRefresh}
                  style={StyleSheet.absoluteFill}
                  loadingFallback={
                    <PullRequestReadStatus pending error={null} terminology={terminology} />
                  }
                  rowsJson={bridge.rowsJson}
                  themeJson={bridge.themeJson}
                  styleJson={bridge.styleJson}
                  tokensPatchJson={bridge.tokensPatchJson}
                  tokensResetKey={bridge.tokensResetKey}
                  collapsedFileIdsJson={bridge.collapsedFileIdsJson}
                  onDebug={onDebug}
                  viewedFileIdsJson={bridge.viewedFileIdsJson}
                  selectedRowIdsJson={bridge.selectedRowIdsJson}
                  searchMatchesJson={find.marksJson}
                  onPressLine={(event) => {
                    const rowId = event.nativeEvent.rowId ?? null;
                    const longPress = event.nativeEvent.gesture === "longPress";
                    if (!longPress && selection.extendTo(rowId)) return;
                    const target = rowId ? data.commentTargetsByRowId.get(rowId) : undefined;
                    const line = target?.lines[target.lineIndex];
                    // Where a tap can't comment, it selects the line for an agent.
                    if (!longPress && line && commentOnLines(event.nativeEvent.fileId, [line]))
                      selection.select(rowId);
                    else selection.startRange(rowId);
                  }}
                  onToggleViewedFile={(event) => {
                    const file = data.files.find((file) => file.id === event.nativeEvent.fileId);
                    if (!file || (!commit && !viewed.canToggle)) return;
                    setFocusShown(true);
                    // Unmarking opens a file, also where files start folded.
                    const opens = startsFolded !== null && viewedIdSet.has(file.id);
                    foldFile(file.id, opens ? false : undefined);
                    if (commit)
                      setCommitViewedPaths((current) => {
                        const next = new Set(current);
                        if (next.has(file.path)) next.delete(file.path);
                        else next.add(file.path);
                        return next;
                      });
                    else void viewed.toggle(file.path);
                  }}
                  onPressNotice={(event) => {
                    const file = data.files.find((file) => file.id === event.nativeEvent.fileId);
                    const gap = data.rows.find(
                      (row) => row.id === event.nativeEvent.rowId,
                    )?.contextGap;
                    if (!file) return;
                    if (gap === undefined) result.loadWithheldFile(file.path);
                    else {
                      // The selection holds line places from before the new lines.
                      selection.clear();
                      setFocusShown(true);
                      void context.open(file, gap);
                    }
                  }}
                  onToggleComment={(event) => {
                    const id = event.nativeEvent.commentId;
                    if (id?.startsWith("discussion:"))
                      navigation.navigate("PullRequestDiscussion", {
                        ...route.params,
                        discussionId: id.slice("discussion:".length),
                      });
                    if (id?.startsWith("draft:")) {
                      const draft = reviewDraft.draft.comments.find(
                        (draft) => draft.id === id.slice("draft:".length),
                      );
                      if (draft)
                        navigation.navigate("PullRequestInlineComment", {
                          ...route.params,
                          ...draft,
                          draftId: draft.id,
                        });
                    }
                  }}
                  onToggleFile={onToggleFile}
                  onVisibleFileChange={(event) => {
                    const fileId = event.nativeEvent.fileId ?? null;
                    setVisibleFileId(fileId);
                    if (Platform.OS === "ios" && fileId !== null) setFocusShown(true);
                  }}
                  appearanceScheme={themeAppearance}
                  rowHeight={nativeReviewDiffStyle.rowHeight}
                  contentWidth={NATIVE_REVIEW_DIFF_CONTENT_WIDTH}
                  contentInsetTop={topBar ? 0 : contentTopInset}
                  contentInsetBottom={Platform.OS === "android" ? toolbarHeight : insets.bottom}
                  contentResetKey={`pull-request:${route.params.environmentId}:${route.params.repository}:${route.params.number}:${commit ?? "all"}`}
                />
              ) : null}
            </View>
          ) : filter.hiddenViewedCount > 0 &&
            !data.rows.length &&
            !result.isPending &&
            !result.error &&
            !seekingFile ? (
            <View style={{ paddingTop: contentTopInset }}>
              <EmptyState
                title={gt`All files are hidden`}
                detail={gt`Viewed files are hidden from this review.`}
                action={
                  <Button
                    label={gt`Show viewed files`}
                    tone="contrast"
                    onPress={filter.showViewedFiles}
                  />
                }
                variant="plain"
              />
            </View>
          ) : filter.hiddenCount > 0 &&
            !data.rows.length &&
            !result.isPending &&
            !result.error &&
            !seekingFile ? (
            <View style={{ paddingTop: contentTopInset }}>
              <EmptyState
                title={gt`Only test files changed`}
                detail={gt`Test files are hidden from this review.`}
                action={
                  <Button label={gt`Show test files`} tone="contrast" onPress={filter.showAll} />
                }
                variant="plain"
              />
            </View>
          ) : !result.isPending && !result.error && !seekingFile ? (
            <EmptyState
              title={gt`Diff unavailable`}
              detail={gt`Open this ${select(
                { term: changeRequestTermKind(terminology) },
                {
                  mr: "merge request",
                  cr: "change request",
                  other: "pull request",
                },
              )} on its provider to view the changes.`}
              variant="plain"
            />
          ) : null}
          {result.nextCursor && result.isPending && data.rows.length && !seekingFile ? (
            <View className="flex-row items-center justify-center gap-2 py-2">
              <AppActivityIndicator size="small" />
              <Text className="text-xs text-foreground-muted">
                <T>Loading more files…</T>
              </Text>
            </View>
          ) : null}
          {result.error && result.nextCursor ? (
            <View className="self-center">
              <Button
                label={gt`Retry loading remaining files`}
                tone="text"
                onPress={result.retry}
              />
            </View>
          ) : null}
          {parsed.kind === "files" && parsed.notice ? (
            <Text className="px-4 py-2 text-2xs text-foreground-muted">{parsed.notice}</Text>
          ) : null}
        </KeyboardAvoidingView>
      </ScreenContent>
      {controls.toolbar}
    </View>
  );
}
