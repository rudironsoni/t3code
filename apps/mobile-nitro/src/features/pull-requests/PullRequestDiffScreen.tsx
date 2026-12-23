import { useAtomValue } from "@effect/atom-react";
import {
  pullRequestReviewKey,
  reviewDraftReplacement,
} from "@t3tools/client-runtime/pull-request-review-drafts";
import { resolveDiffReviewAnchor } from "@t3tools/client-runtime/diff-review-comment";
import {
  EMPTY_PULL_REQUEST_DIFF_FOLDS,
  foldAllPullRequestDiffs,
  isFileDiffCollapsed,
  withFileDiffFold,
  withPullRequestDiffFold,
} from "@t3tools/client-runtime/pull-request-diff-fold";
import { pullRequestDiffSectionTitle } from "@t3tools/client-runtime/pull-request-handoff";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { isTestChangedFile } from "@t3tools/shared/changedFileKind";
import {
  parsePullRequestAnchor,
  pullRequestDiffPathMatches,
  pullRequestLinkCommit,
  resolvePullRequestAnchorRange,
} from "@t3tools/shared/pullRequestAnchor";
import { formatReviewSelectedRangeLabel } from "@t3tools/shared/reviewCommentFormat";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { m as mNow, useLocale, useMessages } from "../../i18n/messages.ts";
import { usePullRefresh } from "../../lib/usePullRefresh.ts";
import {
  SplitInspector,
  type SplitInspectorConfig,
  useCanUseSplitInspector,
  useOptionalSplitView,
} from "../../navigation/splitView.ts";
import type { DetailRoutes } from "../../routes.ts";
import { pullRequests } from "../../state/forge.ts";
import { usePullRequestReviewDraft } from "../../state/pullRequestReviewDrafts.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { preferencesAtom, savePreferences } from "../../state/preferences.ts";
import { useTheme } from "../../ui/theme.ts";
import { alert, chooseOption } from "../../ui/uikit.ts";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { getCachedNativeReviewDiffData } from "../review/nativeReviewDiffAdapter.ts";
import type { NativeReviewDiffRow } from "../review/nativeReviewDiffTypes.ts";
import {
  nativeRowIndex,
  type ReviewDiffScrollTarget,
  ReviewDiffView,
} from "../review/ReviewDiffView.tsx";
import {
  pullRequestTarget,
  usePullRequestDiff,
  usePullRequestFilesViewed,
} from "./pullRequestDiff.ts";
import { PullRequestFilesScreen } from "./PullRequestFilesScreen.tsx";
import {
  useLineSelectionControls,
  selectedLineEnds,
  selectedLinesContext,
  usePullRequestLineSelection,
} from "./PullRequestLineSelection.tsx";
import { type GuideDiffFocus, guideFocusedRows } from "@t3tools/client-runtime/review-guide-tour";
import { usePaneControls } from "../../navigation/paneControls.ts";
import { usePullRequestAgent } from "./pullRequestAgent.ts";
import {
  annotatePullRequestDiff,
  diffLineRange,
  diffReviewFile,
} from "./pullRequestDiffComments.ts";
import { usePullRequestDiffContext } from "./pullRequestDiffContext.ts";
import {
  usePullRequestDiffSearch,
  usePullRequestDiffSearchControls,
} from "./PullRequestDiffSearch.tsx";
import { usePullRequestPermissions } from "./pullRequestPermissions.ts";
import { LoadMoreFiles } from "./PullRequestUI.tsx";
import { SplitDiffView, useSplitDiffAvailable } from "./SplitDiffView.tsx";
import { usePullRequestFileFilter } from "./usePullRequestFileFilter.ts";

/** apps/mobile's PullRequestFile route: the whole diff in the native surface, opened at `path`. */
export function PullRequestDiffScreen() {
  const bottomInset = useBottomInset();
  const theme = useTheme();
  const m = useMessages();
  const locale = useLocale();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["PullRequestDiff"];
  const pullRequest = pullRequestTarget(params);
  const detail = AsyncResult.getOrElse(useAtomValue(pullRequests.detail(pullRequest)), () => null);
  const activity = AsyncResult.getOrElse(
    useAtomValue(pullRequests.activity(pullRequest)),
    () => null,
  );
  const permissions = usePullRequestPermissions(params.environmentId, detail);
  const reviewDraft = usePullRequestReviewDraft(params);
  const diff = usePullRequestDiff(params);
  const { commit } = params;
  // The host's viewed marks are for the whole pull request's files, not one commit's.
  const viewed = usePullRequestFilesViewed(params, commit ? null : detail);
  // Other screens push with the link's params spread in; only the link's own entry follows it.
  const linkAnchor = useMemo(
    () =>
      !params.path && (commit ?? null) === pullRequestLinkCommit(params.navigationUrl)
        ? parsePullRequestAnchor(params.navigationUrl)
        : null,
    [params.path, params.navigationUrl, commit],
  );
  const linkPath = useMemo(
    () =>
      linkAnchor?.kind === "diff" && diff.parsed.kind === "files"
        ? (diff.parsed.files.find((file) =>
            pullRequestDiffPathMatches(linkAnchor.digest, file.path),
          )?.path ?? null)
        : null,
    [linkAnchor, diff.parsed],
  );
  const targetPath = params.path || linkPath;
  const filter = usePullRequestFileFilter(
    diff.parsed,
    viewed,
    targetPath,
    reviewDraft.draft.comments.map((comment) => comment.path),
  );
  const defaultWordWrap = useAtomValue(preferencesAtom, (p) => p.codeWordBreak);
  const [wordWrapOverride, setWordWrapOverride] = useState<boolean | null>(null);
  const wordWrap = wordWrapOverride ?? defaultWordWrap;
  const setWordWrap = (update: (current: boolean) => boolean) =>
    setWordWrapOverride((current) => update(current ?? defaultWordWrap));
  const hideWhitespace = useAtomValue(preferencesAtom, (p) => p.diffIgnoreWhitespace);
  const hideTests = useAtomValue(preferencesAtom, (p) => p.pullRequestHideTestFiles);
  const layout = useAtomValue(preferencesAtom, (p) => p.pullRequestDiffLayout);
  const splitAvailable = useSplitDiffAvailable();
  const splitLayout = splitAvailable && layout === "split";
  const [folds, setFolds] = useState(EMPTY_PULL_REQUEST_DIFF_FOLDS);
  // The file the diff was opened at stays open, even if its Viewed mark loads late, until marked here.
  const [markedTargetPath, setMarkedTargetPath] = useState<string | null>(null);
  const [scrollTarget, setScrollTarget] = useState<ReviewDiffScrollTarget | null>(null);
  // The head the shown diff was read at; line comments anchor to it, as in apps/mobile.
  const scopeKey = pullRequestReviewKey(params);
  const [diffHead, setDiffHead] = useState({ scopeKey, sha: detail?.headSha ?? null });
  if (diffHead.scopeKey !== scopeKey) {
    setDiffHead({ scopeKey, sha: detail?.headSha ?? null });
    setFolds(EMPTY_PULL_REQUEST_DIFF_FOLDS);
    setMarkedTargetPath(null);
  } else if (diffHead.sha === null && detail?.headSha) {
    setDiffHead({ scopeKey, sha: detail.headSha });
  }
  const staleDiff = Boolean(
    !commit && diffHead.sha && detail?.headSha && diffHead.sha !== detail.headSha,
  );
  const contentKey = `pr:${params.repository}:${params.number}:${commit ?? "all"}:${hideWhitespace ? "w" : ""}`;
  const linesScope = `${contentKey}:${commit ?? diffHead.sha ?? ""}`;
  const context = usePullRequestDiffContext({
    params,
    source: diff.parsed,
    shown: filter.parsed,
    scope: linesScope,
  });
  const { parsed } = context;
  const baseData = useMemo(
    () => getCachedNativeReviewDiffData({ parsedDiff: parsed, locale, resolve: m }),
    [parsed, locale, m],
  );
  const reviewThreads = activity?.reviewThreads;
  const data = useMemo(
    () =>
      annotatePullRequestDiff(
        baseData,
        staleDiff || commit ? [] : (reviewThreads ?? []),
        commit ? [] : reviewDraft.draft.comments,
        diffHead.sha ?? undefined,
        m,
      ),
    [baseData, staleDiff, commit, reviewThreads, reviewDraft.draft.comments, diffHead.sha, m],
  );
  const selection = usePullRequestLineSelection(
    data,
    linesScope,
    params.number,
    pullRequestDiffSectionTitle({
      number: params.number,
      commit,
      outdatedHeadSha: staleDiff ? diffHead.sha : null,
    }),
  );
  const { canHandOff } = usePullRequestAgent(params, detail);
  const besideChat = usePaneControls() !== null;
  const { draftId: replacingDraftId, resetOnReload } = reviewDraftReplacement(
    reviewDraft.draft,
    reviewDraft.ready ? diffHead.sha : null,
    params.replacingDraftId,
  );
  const canCommentOnDiff =
    permissions.canInlineComment && !commit && !staleDiff && !diff.pending && diff.error === null;
  const canCommentOnRange = canCommentOnDiff && detail?.capabilities.review.rangeComment === true;

  const reload = async () => {
    if (resetOnReload) navigation.setParams(resetOnReload);
    // The host keeps each file's revision for a while and would answer a changed file as viewed.
    await runAtomCommand(
      appAtomRegistry,
      pullRequests.invalidate,
      { environmentId: pullRequest.environmentId, input: { reference: pullRequest.input } },
      { reportFailure: false },
    );
    const refreshed = diff.refresh();
    appAtomRegistry.refresh(pullRequests.activity(pullRequest));
    // Set with the diff refresh, not before it: until then the old rows are still on screen and
    // must stay marked stale so a tap cannot anchor a comment to them under the new head.
    const head = AsyncResult.getOrElse(
      appAtomRegistry.get(pullRequests.detail(pullRequest)),
      () => null,
    )?.headSha;
    setDiffHead({ scopeKey, sha: head ?? null });
    await refreshed;
  };
  const pull = usePullRefresh(reload);
  const commentOnLines = (
    path: string,
    lines: NonNullable<ReturnType<typeof selectedLineEnds>>,
  ) => {
    if (diffHead.sha === null) return;
    if (staleDiff) {
      alert(
        mNow(msg("The branch changed")),
        mNow(msg("Reload the changes before adding line comments.")),
      );
      return;
    }
    if (!canCommentOnDiff) return;
    const range = diffLineRange(lines.first, lines.last);
    const file =
      diff.parsed.kind === "files"
        ? diff.parsed.files.find((entry) => entry.path === path)
        : undefined;
    if (range === null || file === undefined) return;
    // The host knows the lines as sent; only a line whitespace hiding re-paired needs the shown hunks.
    const anchor =
      resolveDiffReviewAnchor(
        diffReviewFile({ ...file, hunks: file.hostHunks ?? file.hunks }),
        range,
        canCommentOnRange,
      ) ?? resolveDiffReviewAnchor(diffReviewFile(file), range, canCommentOnRange);
    if (anchor === null) {
      alert(
        mNow(msg("Can't comment on this line")),
        mNow(msg("Comments must be anchored to a line within the diff.")),
      );
      return;
    }
    selection.clear();
    navigation.push("PullRequestInlineComment", {
      ...params,
      ...(replacingDraftId ? { draftId: replacingDraftId } : {}),
      path,
      ...(file.previousPath && file.previousPath !== path ? { oldPath: file.previousPath } : {}),
      ...anchor,
      headSha: diffHead.sha,
      code: anchor.startPosition ? lines.code : lines.last.content,
    });
  };
  const pressLine = (rowId: string, gesture: "tap" | "longPress") => {
    if ((canHandOff || canCommentOnRange) && selection.press(rowId, gesture)) return;
    const line = data.commentTargetsByRowId.get(rowId);
    const picked = line?.lines[line.lineIndex];
    if (line && picked)
      commentOnLines(line.filePath, { first: picked, last: picked, code: picked.content });
  };
  const openComment = (commentId: string) => {
    if (commentId.startsWith("discussion:"))
      navigation.push("PullRequestDiscussion", {
        ...params,
        discussionId: commentId.slice("discussion:".length),
      });
    if (commentId.startsWith("draft:")) {
      const draft = reviewDraft.draft.comments.find(
        (entry) => entry.id === commentId.slice("draft:".length),
      );
      if (draft)
        navigation.push("PullRequestInlineComment", { ...params, ...draft, draftId: draft.id });
    }
  };

  const target = targetPath ? data.files.find((file) => file.path === targetPath) : undefined;
  const needsTargetPage = targetPath === null ? linkAnchor?.kind === "diff" : target === undefined;
  const { loadMore } = diff;
  const viewedIds = data.files.filter((file) => viewed.isViewed(file.path)).map((file) => file.id);
  const startsFolded = useAtomValue(preferencesAtom, (p) => p.diffFilesCollapsed);
  const heldOpenPath = target?.path === markedTargetPath ? null : target?.path;
  const isCollapsed = (file: { readonly id: string; readonly path: string }) => {
    const group = isTestChangedFile(file.path) ? folds.test : folds.source;
    return isFileDiffCollapsed(
      file.path,
      group.override,
      group.choices,
      file.path !== heldOpenPath && (startsFolded || viewedIds.includes(file.id)),
    );
  };
  const collapsedIds = data.files.filter(isCollapsed).map((file) => file.id);
  const allCollapsed = data.files.length > 0 && collapsedIds.length === data.files.length;
  /** Undefined goes back to following the file's viewed mark. */
  const foldFile = (fileId: string, collapsed: boolean | undefined) => {
    const path = data.files.find((file) => file.id === fileId)?.path;
    if (path === undefined) return;
    setFolds((current) =>
      withPullRequestDiffFold(current, isTestChangedFile(path), (choices) =>
        withFileDiffFold(choices, path, collapsed),
      ),
    );
  };
  // Native scrolls to its first row again whenever rows or folds change, so it is dropped once the
  // reader scrolls away from where it was shown, or picks, folds or marks a file. A link followed
  // later on this same screen brings its own.
  const openKey = `${scopeKey}:${commit ?? ""}:${params.path ?? ""}:${params.navigationUrl ?? ""}:${params.navigationId ?? 0}`;
  const [focusShownFor, setFocusShownFor] = useState<string | null>(null);
  const focusShown = focusShownFor === openKey;
  const dropFocus = () => setFocusShownFor(openKey);
  const shownFirstRow = useRef<{ readonly key: string; readonly row: number } | null>(null);
  const toggleAllFiles = () => {
    dropFocus();
    setFolds((current) =>
      foldAllPullRequestDiffs(
        current,
        allCollapsed ? "expanded" : "folded",
        hideTests
          ? {
              shownKeys: data.files
                .filter((file) => isTestChangedFile(file.path))
                .map((file) => file.path),
            }
          : null,
      ),
    );
  };
  const showRow = (row: Pick<NativeReviewDiffRow, "id" | "fileId">) => {
    dropFocus();
    if (row.fileId) foldFile(row.fileId, false);
    setScrollTarget((current) => ({ rowId: row.id, request: (current?.request ?? 0) + 1 }));
  };
  const search = usePullRequestDiffSearch(data.rows, showRow);
  // The opened file may sit on a later page. With no file shown (every loaded file is hidden),
  // the empty state has no scroll to load more from.
  // A search covers the whole change, so it reads the files still to come.
  const needsNextPage = needsTargetPage || data.files.length === 0 || search.query !== "";
  useEffect(() => {
    if (needsNextPage) loadMore();
  }, [loadMore, needsNextPage]);
  const focus = useMemo((): GuideDiffFocus | undefined => {
    if (params.focus) return params.focus;
    if (linkAnchor?.kind !== "diff" || linkAnchor.range === null) return undefined;
    const range = resolvePullRequestAnchorRange(linkAnchor.range, (line) =>
      data.rows.some(
        (row) => row.fileId === target?.id && row.change === "delete" && row.oldLineNumber === line,
      ),
    );
    const side = (of: "left" | "right") => (of === "left" ? "old" : "new");
    return {
      side: side(range.side),
      endSide: side(range.endSide),
      start: Math.min(range.start, range.end),
      end: Math.max(range.start, range.end),
      ...(range.side === range.endSide ? {} : { start: range.start, end: range.end }),
    };
  }, [params.focus, linkAnchor, data.rows, target?.id]);
  const focusedRowIds = useMemo(
    () => guideFocusedRows(data.rows, target?.id, focus).map((row) => row.id),
    [data.rows, target?.id, focus],
  );
  const focusIndex =
    focusedRowIds[0] === undefined ? -1 : nativeRowIndex(data.rows, focusedRowIds[0], collapsedIds);
  const dropFocusOnScroll = (first: number, last: number) => {
    if (focusShown || focusIndex < 0) return;
    const row = data.rows.findIndex((entry) => entry.id === focusedRowIds[0]);
    if (shownFirstRow.current?.key === openKey) {
      if (first !== shownFirstRow.current.row) dropFocus();
    } else if (row >= first && row <= last) shownFirstRow.current = { key: openKey, row: first };
  };

  const loadMoreNearEnd = (fileId: string | null) => {
    const index = data.files.findIndex((file) => file.id === fileId);
    if (index >= data.files.length - 3) diff.loadMore();
  };
  const canUseInspector = useCanUseSplitInspector();
  const split = useOptionalSplitView();
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  /** After the rows were drawn anew, which starts them over from the top. */
  const stayAtFile = () => {
    if (selectedFileId) showRow({ id: `${selectedFileId}:header`, fileId: selectedFileId });
  };
  // Hiding whitespace gives the files new ids, so the one to stay at is looked up by its path.
  const [stayAfter, setStayAfter] = useState<{
    readonly path: string;
    readonly hideWhitespace: boolean;
  } | null>(null);
  if (stayAfter?.hideWhitespace === hideWhitespace) {
    setStayAfter(null);
    const file = data.files.find((entry) => entry.path === stayAfter.path);
    if (file) {
      setSelectedFileId(file.id);
      showRow({ id: `${file.id}:header`, fileId: file.id });
    }
  }
  const scrollToChangedFile = (fileId: string) => {
    setSelectedFileId(fileId);
    showRow({ id: `${fileId}:header`, fileId });
  };
  const jumpToFile = () => {
    if (canUseInspector && split !== null && data.files.length > 0) {
      if (split.isInspectorVisible) split.hideInspector();
      else split.showInspector();
      return;
    }
    void chooseOption(
      mNow(msg("Jump to file")),
      data.files.map((file) => ({
        title: `${file.path}  +${file.additions} −${file.deletions}`,
        selected: viewedIds.includes(file.id),
      })),
    ).then((index) => {
      const file = data.files[index];
      if (file === undefined) return;
      scrollToChangedFile(file.id);
    });
  };
  const inspectorConfig: SplitInspectorConfig | null = !canUseInspector
    ? null
    : {
        active: "files",
        ...(data.files.length > 0 ? { revealKey: scopeKey } : {}),
        revision: `${scopeKey}:${commit ?? ""}:${filter.key}:${diff.pending}:${diff.nextCursor}:${data.files.map((file) => file.id).join(",")}:${viewedIds.join(",")}:${selectedFileId ?? target?.id ?? ""}`,
        panes: [
          {
            key: "files",
            title: m(msg("Files changed")),
            render: () => (
              <PullRequestFilesScreen
                inspector={{
                  params,
                  diff: { ...diff, refresh: reload },
                  selectedPath:
                    data.files.find((file) => file.id === selectedFileId)?.path ??
                    target?.path ??
                    null,
                  onSelectPath: (path) => {
                    const file = data.files.find((entry) => entry.path === path);
                    if (file) scrollToChangedFile(file.id);
                  },
                  viewed,
                  filter,
                }}
              />
            ),
          },
        ],
      };

  const empty =
    data.rows.length === 0
      ? diff.error
        ? {
            icon: "exclamationmark.triangle",
            title: m(msg("Couldn't load changes")),
            detail: diff.error,
          }
        : diff.pending
          ? { icon: "ellipsis", title: m(msg("Loading changes")), detail: "" }
          : filter.hiddenViewed > 0
            ? {
                icon: "line.3.horizontal.decrease.circle",
                title: m(msg("All files are hidden")),
                detail: m(msg("Viewed files are hidden from this review.")),
                actionLabel: m(msg("Show all files")),
                onAction: filter.showAll,
              }
            : filter.hiddenTests > 0
              ? {
                  icon: "line.3.horizontal.decrease.circle",
                  title: m(msg("Only test files changed")),
                  detail: m(msg("Test files are hidden from this review.")),
                  actionLabel: m(msg("Show test files")),
                  onAction: filter.showAll,
                }
              : { icon: "doc", title: m(msg("No text changes")), detail: "" }
      : null;
  const viewGroup = m(msg({ context: "menu section, display options" })`View`);
  const { range } = selection;
  const selectedRowIds =
    range !== null ? selection.selectedRowIds : search.marks === null ? focusedRowIds : [];
  const picked = useLineSelectionControls(
    range === null
      ? null
      : {
          label: formatReviewSelectedRangeLabel(range),
          single: range.startIndex === range.endIndex,
          onClear: selection.clear,
          actions: [
            ...(canCommentOnRange || (canCommentOnDiff && range.startIndex === range.endIndex)
              ? [
                  {
                    label: m(msg({ context: "button, write a comment" })`Comment`),
                    icon: "text.bubble",
                    onPress: () => {
                      const lines = selectedLineEnds(range);
                      if (lines) commentOnLines(range.filePath, lines);
                    },
                  },
                ]
              : []),
            ...(canHandOff
              ? [
                  {
                    label: m(msg("Ask agent")),
                    icon: "sparkles",
                    onPress: () => {
                      selection.clear();
                      navigation.push("PullRequestAskAgent", {
                        ...params,
                        comment: selectedLinesContext(range),
                        ...(besideChat ? { besideChat } : {}),
                      });
                    },
                  },
                ]
              : []),
          ],
        },
  );
  const found = usePullRequestDiffSearchControls(
    search,
    diff.error === null && (diff.pending || diff.nextCursor !== null),
  );
  // Picked lines replace the bar's search field with their own buttons.
  const searching = picked.header === null ? found : null;
  const toggleFile = (fileId: string) => {
    dropFocus();
    foldFile(fileId, !collapsedIds.includes(fileId));
  };
  const toggleViewed = viewed.supported
    ? {
        onToggleViewedFile: (fileId: string) => {
          const file = data.files.find((entry) => entry.id === fileId);
          if (file === undefined || !viewed.canToggle) return;
          dropFocus();
          // Marking a file viewed closes it, as on the host, and unmarking opens it again.
          const opens = startsFolded && viewedIds.includes(fileId);
          foldFile(fileId, opens ? false : undefined);
          if (file.path === target?.path) setMarkedTargetPath(file.path);
          void viewed.toggle(file.path);
        },
      }
    : {};
  const openRowId = focusedRowIds[0] ?? (target ? `${target.id}:header` : undefined);
  const contentResetKey = `${contentKey}:${filter.key}:${focusedRowIds.length > 0 ? openKey : ""}`;
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.codeBackground }}>
      {canUseInspector ? <SplitInspector config={inspectorConfig} /> : null}
      <NavigationBar
        title={
          commit
            ? { text: m(msg("Commit changes")), subtitle: commit.slice(0, 7) }
            : {
                text: m(msg`#${{ number: params.number }} changes`),
                ...(staleDiff
                  ? { subtitle: m(msg("Branch changed · Reload to comment")) }
                  : replacingDraftId
                    ? { subtitle: m(msg("Tap a line to move the draft")) }
                    : {}),
              }
        }
        actions={{
          items: [
            ...(staleDiff
              ? [{ id: "reload", title: m(msg("Reload changes")), systemImage: "arrow.clockwise" }]
              : []),
            // A side panel's bar has room for few buttons, so its menu holds this one.
            ...(besideChat
              ? []
              : [{ id: "files", title: m(msg("Jump to file")), systemImage: "list.bullet" }]),
          ],
          onSelect: (id) => (id === "reload" ? void reload() : jumpToFile()),
        }}
        filters={{
          items: [
            ...(besideChat && data.files.length > 0
              ? [
                  {
                    id: "files",
                    title: m(msg("Jump to file")),
                    group: m(msg("Files")),
                    on: false,
                  },
                ]
              : []),
            ...filter.menuItems,
            ...(data.files.length === 0
              ? []
              : [
                  {
                    id: "fold-all",
                    title: allCollapsed ? m(msg("Expand all files")) : m(msg("Collapse all files")),
                    group: m(msg("Files")),
                    on: false,
                  },
                ]),
            {
              id: "whitespace",
              title: m(msg("Hide whitespace changes")),
              group: viewGroup,
              on: hideWhitespace,
            },
            ...(splitLayout
              ? []
              : [{ id: "word-wrap", title: m(msg("Word wrap")), group: viewGroup, on: wordWrap }]),
            ...(splitAvailable
              ? [
                  {
                    id: "layout:stacked",
                    title: m(msg({ context: "diff layout" })`Stacked`),
                    group: m(msg("Diff layout")),
                    on: !splitLayout,
                  },
                  {
                    id: "layout:split",
                    title: m(msg({ context: "diff layout" })`Split`),
                    group: m(msg("Diff layout")),
                    on: splitLayout,
                  },
                ]
              : []),
          ],
          onSelect: (id) => {
            if (id === "files") jumpToFile();
            else if (id === "word-wrap") setWordWrap((wrap) => !wrap);
            else if (id === "fold-all") toggleAllFiles();
            else if (id === "whitespace") {
              const path = data.files.find((file) => file.id === selectedFileId)?.path;
              setStayAfter(path ? { path, hideWhitespace: !hideWhitespace } : null);
              void savePreferences({ diffIgnoreWhitespace: !hideWhitespace });
            } else if (id === "layout:stacked" || id === "layout:split") {
              void savePreferences({
                pullRequestDiffLayout: id === "layout:split" ? "split" : "stacked",
              }).then(stayAtFile);
            } else filter.onSelect(id);
          },
        }}
        search={{
          placeholder: m(msg("Find in diff")),
          debounceMs: 200,
          onChange: (text) => search.find(text, selectedFileId ?? target?.id ?? null),
          onActiveChange: (active) => {
            if (!active) search.find("", null);
          },
          onSubmit: (text) =>
            text === search.query ? search.step(1) : search.find(text, selectedFileId),
        }}
        {...searching?.header}
        {...picked.header}
      />
      <View layout={{ flex: 1 }}>
        {empty ? (
          <ListMessage {...empty} />
        ) : splitLayout ? (
          <SplitDiffView
            key={contentResetKey}
            data={data}
            collapsedFileIds={collapsedIds}
            viewedFileIds={viewedIds}
            selectedRowIds={selectedRowIds}
            searchMarks={search.marks}
            scrollTarget={scrollTarget ?? (openRowId ? { rowId: openRowId, request: 0 } : null)}
            extraTopInset={searching?.clearance ?? 0}
            extraBottomInset={picked.clearance}
            more={diff.nextCursor === null ? null : { busy: diff.pending, error: diff.error }}
            onLoadMore={diff.error === null ? diff.loadMore : diff.retry}
            onToggleFile={toggleFile}
            {...toggleViewed}
            onPressLine={pressLine}
            onPressNotice={context.press}
            onToggleComment={openComment}
            refreshing={pull.refreshing}
            onPullToRefresh={pull.onRefresh}
          />
        ) : (
          <ReviewDiffView
            data={data}
            contentResetKey={contentResetKey}
            collapsedFileIds={collapsedIds}
            selectedRowIds={selectedRowIds}
            searchMarks={search.marks}
            extraTopInset={searching?.clearance ?? 0}
            extraBottomInset={picked.clearance}
            viewedFileIds={viewedIds}
            initialFileId={focusIndex >= 0 ? "" : (target?.id ?? "")}
            initialRowIndex={focusShown ? -1 : focusIndex}
            scrollTarget={scrollTarget}
            wordWrap={wordWrap}
            onVisibleFileChange={(fileId) => {
              if (fileId !== null) setSelectedFileId(fileId);
              loadMoreNearEnd(fileId);
            }}
            onVisibleRowRange={dropFocusOnScroll}
            onToggleFile={toggleFile}
            {...toggleViewed}
            onPressLine={pressLine}
            onPressNotice={(fileId, rowId) => {
              dropFocus();
              context.press(fileId, rowId);
            }}
            onToggleComment={openComment}
            refreshing={pull.refreshing}
            onPullToRefresh={pull.onRefresh}
          />
        )}
        {searching?.bar}
      </View>
      {!empty && !splitLayout && picked.bar === null && diff.error !== null && diff.nextCursor ? (
        <View layout={{ paddingBottom: bottomInset }}>
          <LoadMoreFiles busy={diff.pending} error={diff.error} onPress={diff.retry} />
        </View>
      ) : null}
      {picked.bar}
    </View>
  );
}
