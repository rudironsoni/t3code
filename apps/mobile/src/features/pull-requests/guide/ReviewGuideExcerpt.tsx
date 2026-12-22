import { useNavigation } from "@react-navigation/native";
import { part, plural, useGT, useMessages, useLocale } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { FileDiffMetadata } from "@pierre/diffs";
import type { PullRequestReviewGuideExcerpt } from "@t3tools/contracts/pullRequestReviewGuide";
import { excerptRows, fileDiffRows, rowsToPatch } from "@t3tools/client-runtime/review-guide-tour";
import { AppText as Text } from "../../../components/ui/AppText";
import { SymbolView } from "../../../components/ui/AppSymbol";
import { Button } from "../../../components/ui/Button";
import { IconButton } from "../../../components/ui/IconButton";
import {
  resolveNativeReviewDiffView,
  type NativeReviewDiffViewProps,
} from "../../diffs/nativeReviewDiffSurface";
import { buildNativeReviewDiffData } from "../../review/nativeReviewDiffAdapter";
import { buildReviewParsedDiff } from "../../review/reviewModel";
import { useNativeReviewDiffBridge } from "../../review/useNativeReviewDiffBridge";
import { useAppearanceCodeSurface } from "../../settings/appearance/useAppearanceCodeSurface";
import { useAppearancePreferences } from "../../settings/appearance/AppearancePreferencesProvider";
import { PullRequestMarkdown } from "../PullRequestMarkdown";
import { annotatePullRequestDiff, reviewLinesAnchor } from "../pullRequestDiffComments";
import type { PullRequestParams } from "../usePullRequestDiff";
import { selectedLinesContext, usePullRequestLineSelection } from "../usePullRequestLineSelection";
import { usePullRequestReviewDraft } from "../usePullRequestReviewDraft";

const EMPTY_IDS: readonly string[] = [];

export function ReviewGuideExcerpt({
  excerpt,
  file,
  loading,
  params,
  headSha,
  canComment,
  rangeComment,
  canAskAgent,
  onOpen,
}: {
  readonly excerpt: PullRequestReviewGuideExcerpt;
  readonly file: FileDiffMetadata | undefined;
  readonly loading: boolean;
  readonly params: PullRequestParams;
  /** The head the guide was written for. */
  readonly headSha: string;
  readonly canComment: boolean;
  readonly rangeComment: boolean;
  readonly canAskAgent: boolean;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { nativeReviewDiffStyle, codeWordBreak } = useAppearanceCodeSurface();
  const { themeAppearance } = useAppearancePreferences();
  const locale = useLocale();
  const slice = excerptPatch(file, excerpt);
  const navigation = useNavigation();
  const { draft: reviewDraft } = usePullRequestReviewDraft(params);
  const lineData = (() => {
    const parsed = buildNativeReviewDiffData({
      parsedDiff: buildReviewParsedDiff(slice, `guide:${excerpt.path}:${excerpt.start}`, messages),
      locale,
      resolve: messages,
    });
    return {
      ...parsed,
      rows: parsed.rows.filter((row) => row.kind !== "file" && row.kind !== "hunk"),
    };
  })();
  const data = annotatePullRequestDiff(lineData, [], reviewDraft.comments, headSha, messages);
  const selection = usePullRequestLineSelection({
    section: {
      sectionId: `pull-request-guide:${excerpt.path}:${excerpt.side}:${excerpt.start}-${excerpt.end}`,
      // oxlint-disable-next-line t3code/no-untranslated-copy -- context title sent to the agent
      sectionTitle: "Review guide",
    },
    headSha,
    data: lineData,
  });
  const { target } = selection;
  const lineAnchor = (lines: typeof selection.lines) =>
    canComment ? reviewLinesAnchor([file], lines, rangeComment) : null;
  const commentOnLines = (lines: typeof selection.lines) => {
    const anchor = lineAnchor(lines);
    if (!file || !anchor) return false;
    navigation.navigate("PullRequestInlineComment", {
      ...params,
      path: excerpt.path,
      ...(file.prevName && file.prevName !== excerpt.path ? { oldPath: file.prevName } : {}),
      ...anchor,
      headSha,
      code: lines.map((line) => line.content).join("\n"),
    });
    return true;
  };
  const pressLine: NonNullable<NativeReviewDiffViewProps["onPressLine"]> = ({ nativeEvent }) => {
    if (!canComment && !canAskAgent) return onOpen();
    const rowId = nativeEvent.rowId ?? null;
    const longPress = nativeEvent.gesture === "longPress";
    if (!longPress && selection.extendTo(rowId)) return;
    const pressed = rowId ? lineData.commentTargetsByRowId.get(rowId) : undefined;
    const line = pressed?.lines[pressed.lineIndex];
    if (!longPress && line && commentOnLines([line])) selection.select(rowId);
    else selection.startRange(rowId);
  };
  const bridge = useNativeReviewDiffBridge({
    threadKey: null,
    sectionId: `guide:${excerpt.path}:${excerpt.start}`,
    diff: slice,
    data,
    collapsedFileIds: EMPTY_IDS,
    viewedFileIds: EMPTY_IDS,
    selectedRowIds: selection.rowIds,
    canHighlight: true,
  });
  const [measuredHeight, setMeasuredHeight] = useState<{ key: string; height: number } | null>(
    null,
  );
  const measurementKey = `${slice}:${data.rows.length}:${codeWordBreak}:${nativeReviewDiffStyle.rowHeight}`;
  const [NativeDiff] = useState(() => resolveNativeReviewDiffView());
  return (
    <View className="gap-3">
      {excerpt.caption.trim() ? (
        <PullRequestMarkdown lineBreaks={false} markdown={excerpt.caption} />
      ) : null}
      <View className="overflow-hidden rounded-lg border border-border-subtle">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Open ${{ path: excerpt.path }} at line ${{ line: excerpt.start }} in full diff`}
          onPress={onOpen}
          className="min-h-11 flex-row items-center gap-3 border-b border-border-subtle px-3 py-2 active:opacity-60"
        >
          <Text
            className="min-w-0 flex-1 text-xs text-foreground-muted"
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            {excerpt.path}
          </Text>
          <Text className="text-2xs text-foreground-muted">
            {excerpt.start}–{excerpt.end}
          </Text>
          <SymbolView name="arrow.up.right" size={13} tintColorClassName="accent-icon-muted" />
        </Pressable>
        {NativeDiff && data.rows.length ? (
          <View
            style={{
              height:
                measuredHeight?.key === measurementKey
                  ? measuredHeight.height
                  : data.rows.length * nativeReviewDiffStyle.rowHeight,
            }}
          >
            <NativeDiff
              scrollEnabled={false}
              bounces={false}
              appearanceScheme={themeAppearance}
              rowHeight={nativeReviewDiffStyle.rowHeight}
              contentWidth={2800}
              style={{ flex: 1 }}
              rowsJson={bridge.rowsJson}
              themeJson={bridge.themeJson}
              styleJson={bridge.styleJson}
              tokensPatchJson={bridge.tokensPatchJson}
              tokensResetKey={bridge.tokensResetKey}
              onDebug={(event) => {
                bridge.onDebug(event);
                const { message, contentHeight } = event.nativeEvent;
                if (message === "metrics" && typeof contentHeight === "number") {
                  setMeasuredHeight((current) =>
                    current?.key === measurementKey && current.height === contentHeight
                      ? current
                      : { key: measurementKey, height: contentHeight },
                  );
                }
              }}
              selectedRowIdsJson={bridge.selectedRowIdsJson}
              onPressLine={pressLine}
              onToggleComment={({ nativeEvent }) => {
                const draft = reviewDraft.comments.find(
                  (comment) => `draft:${comment.id}` === nativeEvent.commentId,
                );
                if (draft)
                  navigation.navigate("PullRequestInlineComment", {
                    ...params,
                    ...draft,
                    draftId: draft.id,
                  });
              }}
            />
          </View>
        ) : (
          <Text className="p-3 text-xs text-foreground-muted">
            {loading
              ? gt`Loading ${{ path: excerpt.path }}…`
              : gt`${{ location: `${excerpt.path}:${excerpt.start}–${excerpt.end}` }} is not in the loaded diff.`}
          </Text>
        )}
        {selection.ranging && target ? (
          <View className="flex-row items-center gap-1 border-t border-border-subtle px-1">
            <IconButton
              icon="xmark"
              accessibilityLabel={gt`Clear selection`}
              onPress={selection.clear}
            />
            <View className="min-w-0 flex-1">
              {canAskAgent ? (
                <Button
                  size="compact"
                  tone="primary"
                  label={gt`${plural(
                    { count: selection.lines.length },
                    {
                      one: part`Ask agent · ${{ count: selection.lines.length }} line`,
                      other: part`Ask agent · ${{ count: selection.lines.length }} lines`,
                    },
                  )}`}
                  onPress={() =>
                    navigation.navigate("PullRequestAskAgent", {
                      ...params,
                      comment: selectedLinesContext(target),
                    })
                  }
                />
              ) : null}
            </View>
            {lineAnchor(selection.lines) ? (
              <IconButton
                icon="plus.bubble"
                accessibilityLabel={gt`Add review comment`}
                onPress={() => void commentOnLines(selection.lines)}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function excerptPatch(
  file: FileDiffMetadata | undefined,
  excerpt: PullRequestReviewGuideExcerpt,
): string {
  if (!file) return "";
  try {
    return rowsToPatch(
      excerpt.path,
      file.prevName ?? excerpt.path,
      excerptRows(fileDiffRows(file), excerpt),
    );
  } catch {
    return "";
  }
}
