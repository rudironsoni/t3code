import { type DiffSearchMarks, pairSplitDiffRows } from "@t3tools/client-runtime/diff-rows";
import { flattenThemeColor, themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  List,
  ListDataSource,
  type ListItem,
  type ListRenderers,
  Text,
  useKeyboardInset,
  View,
} from "nitro-ui-renderer";

import { usePaneControls } from "../../navigation/paneControls.ts";
import { resolveCodeSurfaceMetrics } from "../../state/preferences.logic.ts";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { MONO_FONT_ASSETS, useAppearanceTypography } from "../../ui/fonts.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { LoadMoreFiles } from "./PullRequestUI.tsx";
import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter.ts";
import type { NativeReviewDiffRow } from "../review/nativeReviewDiffTypes.ts";
import type { ReviewDiffScrollTarget } from "../review/ReviewDiffView.tsx";
import { useDiffCountColors, useNativeReviewDiffTheme } from "../review/useDiffColors.ts";
import { useScreenSize } from "../thread/embedWidth.ts";

const MIN_SPLIT_WIDTH = 640;

/** Whether two columns of code fit: a phone on its side, a tablet, not the panel beside a chat. */
export function useSplitDiffAvailable(): boolean {
  const { width } = useScreenSize();
  const insets = useSafeArea("left", "right");
  const inPane = usePaneControls() !== null;
  return !inPane && width - insets.left - insets.right >= MIN_SPLIT_WIDTH;
}

type LineRow = NativeReviewDiffRow & { readonly change: "context" | "add" | "delete" };

type Rows = {
  file: {
    readonly row: NativeReviewDiffRow;
    readonly collapsed: boolean;
    readonly viewed: boolean;
  };
  note: { readonly row: NativeReviewDiffRow };
  pair: {
    readonly left: LineRow | null;
    readonly right: LineRow | null;
    readonly numberWidth: number;
  };
  comment: { readonly row: NativeReviewDiffRow };
  more: { readonly busy: boolean; readonly error: string | null };
};

interface SplitDiffState {
  /** Read by the visible lines, so picking one doesn't rebuild a large diff's rows. */
  readonly selectedRowIds: ReadonlyArray<string>;
  /** Marks the matching lines; a text row cannot color part of its text. */
  readonly searchMarks: DiffSearchMarks | null;
  readonly onToggleFile: (fileId: string) => void;
  readonly onToggleViewedFile?: (fileId: string) => void;
  readonly onPressLine: (rowId: string, gesture: "tap" | "longPress") => void;
  readonly onPressNotice: (fileId: string, rowId: string) => void;
  readonly onToggleComment: (commentId: string) => void;
  readonly onLoadMore: () => void;
}

const SplitDiffContext = createContext<SplitDiffState>({
  selectedRowIds: [],
  searchMarks: null,
  onToggleFile: () => {},
  onPressLine: () => {},
  onPressNotice: () => {},
  onToggleComment: () => {},
  onLoadMore: () => {},
});

function FileHeader(props: Rows["file"]) {
  const theme = useTheme();
  const countColors = useDiffCountColors();
  const diff = useContext(SplitDiffContext);
  const { row, collapsed, viewed } = props;
  const fileId = row.fileId ?? "";
  const { onToggleViewedFile } = diff;
  return (
    <View
      layout={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}
      style={{ background: theme.subtle }}
    >
      <Pressable
        onPress={() => diff.onToggleFile(fileId)}
        layout={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 48,
          paddingLeft: 12,
          paddingRight: 10,
        }}
      >
        <Icon
          name={collapsed ? "chevron.right" : "chevron.down"}
          size={11}
          color={theme.iconMuted}
        />
        <Text
          fontSize={13}
          fontWeight="semibold"
          color={theme.foreground}
          numberOfLines={2}
          layout={{ flex: 1 }}
        >
          {row.previousPath ? `${row.previousPath} → ${row.filePath ?? ""}` : (row.filePath ?? "")}
        </Text>
        <Text fontSize={12} fontWeight="semibold" color={countColors.added}>
          {`+${row.additions ?? 0}`}
        </Text>
        <Text fontSize={12} fontWeight="semibold" color={countColors.removed}>
          {`−${row.deletions ?? 0}`}
        </Text>
      </Pressable>
      {onToggleViewedFile ? (
        <Pressable
          onPress={() => onToggleViewedFile(fileId)}
          layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
        >
          <Icon
            name={viewed ? "checkmark.circle.fill" : "checkmark.circle"}
            size={18}
            color={viewed ? theme.online : theme.iconMuted}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

/** A hunk's header, or a note such as the unchanged lines left out. */
function Note(props: Rows["note"]) {
  const theme = useTheme();
  const diff = useContext(SplitDiffContext);
  const { row } = props;
  return (
    <Pressable
      onPress={() => diff.onPressNotice(row.fileId ?? "", row.id)}
      disabled={row.actionable !== true}
      layout={{
        justifyContent: "center",
        minHeight: row.actionable ? 40 : 28,
        paddingLeft: 12,
        paddingRight: 12,
      }}
      style={{ background: row.tone === "warning" ? theme.warningBackground : theme.subtle }}
    >
      <Text
        fontSize={12}
        color={row.actionable ? theme.primaryText : theme.secondary}
        numberOfLines={row.kind === "hunk" ? 1 : 0}
      >
        {row.text ?? ""}
      </Text>
    </Pressable>
  );
}

function LineCell(props: {
  readonly row: LineRow | null;
  readonly side: "left" | "right";
  readonly numberWidth: number;
}) {
  const theme = useTheme();
  const colors = useNativeReviewDiffTheme();
  const typography = useAppearanceTypography();
  const metrics = resolveCodeSurfaceMetrics(typography.appearance.codeFontSize);
  const diff = useContext(SplitDiffContext);
  const font = typography.monoFont ?? MONO_FONT_ASSETS.meslo;
  const { row } = props;
  if (row === null) return <View layout={{ flex: 1 }} style={{ background: theme.subtle }} />;
  const number = props.side === "left" ? row.oldLineNumber : row.newLineNumber;
  const background =
    row.change === "add"
      ? colors.addBackground
      : row.change === "delete"
        ? colors.deleteBackground
        : colors.background;
  const found = diff.searchMarks?.rangesByRowId[row.id] !== undefined;
  const tint = diff.selectedRowIds.includes(row.id)
    ? themeColorWithAlpha(colors.selection, 0.22)
    : found
      ? themeColorWithAlpha(
          colors.warningText,
          diff.searchMarks?.currentRowId === row.id ? 0.45 : 0.18,
        )
      : null;
  return (
    <Pressable
      onPress={() => diff.onPressLine(row.id, "tap")}
      onLongPress={() => diff.onPressLine(row.id, "longPress")}
      layout={{
        flex: 1,
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 8,
        minHeight: metrics.rowHeight,
        paddingLeft: 6,
        paddingRight: 8,
        paddingTop: 1,
        paddingBottom: 1,
      }}
      style={{
        background: tint === null ? background : flattenThemeColor(tint, background),
      }}
    >
      <Text
        {...(font ? { font } : {})}
        fontSize={metrics.lineNumberFontSize}
        lineHeight={metrics.rowHeight - 2}
        color={colors.mutedText}
        textAlign="end"
        layout={{ width: props.numberWidth }}
      >
        {String(number ?? "")}
      </Text>
      <Text
        {...(font ? { font } : {})}
        fontSize={metrics.fontSize}
        lineHeight={metrics.rowHeight - 2}
        color={colors.text}
        numberOfLines={0}
        layout={{ flex: 1 }}
      >
        {row.content ?? ""}
      </Text>
    </Pressable>
  );
}

function Pair(props: Rows["pair"]) {
  const theme = useTheme();
  return (
    <View layout={{ flexDirection: "row" }}>
      <LineCell row={props.left} side="left" numberWidth={props.numberWidth} />
      <View layout={{ width: 1 }} style={{ background: theme.border }} />
      <LineCell row={props.right} side="right" numberWidth={props.numberWidth} />
    </View>
  );
}

function CommentCard(props: Rows["comment"]) {
  const theme = useTheme();
  const diff = useContext(SplitDiffContext);
  const { row } = props;
  return (
    <View layout={{ paddingLeft: 12, paddingRight: 12, paddingTop: 6, paddingBottom: 6 }}>
      <Pressable
        onPress={() => diff.onToggleComment(row.id)}
        layout={{ gap: 4, padding: 12 }}
        style={{ background: theme.groupedCard, cornerRadius: 12 }}
      >
        <Text fontSize={11} color={theme.secondary}>
          {row.commentTitle ?? row.commentRangeLabel ?? ""}
        </Text>
        <Text fontSize={13} color={theme.foreground} numberOfLines={8}>
          {row.commentText ?? ""}
        </Text>
      </Pressable>
    </View>
  );
}

function LoadMore(props: Rows["more"]) {
  const diff = useContext(SplitDiffContext);
  return <LoadMoreFiles {...props} onPress={diff.onLoadMore} />;
}

const renderers: ListRenderers<Rows> = {
  file: ({ item }) => <FileHeader {...item.data} />,
  note: ({ item }) => <Note {...item.data} />,
  pair: ({ item }) => <Pair {...item.data} />,
  comment: ({ item }) => <CommentCard {...item.data} />,
  more: ({ item }) => <LoadMore {...item.data} />,
};

function isLineRow(row: NativeReviewDiffRow): row is LineRow {
  return row.kind === "line" && row.change !== undefined;
}

/** The diff's rows with each run of lines in two columns, and where each row went. */
function splitItems(
  rows: ReadonlyArray<NativeReviewDiffRow>,
  marks: {
    readonly collapsed: ReadonlySet<string>;
    readonly viewed: ReadonlySet<string>;
  },
) {
  const items: Array<ListItem<Rows>> = [];
  const places = new Map<string, { readonly type: keyof Rows; readonly key: string }>();
  const digits = rows.reduce(
    (widest, row) => Math.max(widest, String(row.newLineNumber ?? row.oldLineNumber ?? "").length),
    2,
  );
  const numberWidth = digits * 8;
  let index = 0;
  while (index < rows.length) {
    const row = rows[index]!;
    const fileId = row.fileId ?? "";
    if (row.kind === "file") {
      items.push({
        type: "file",
        key: row.id,
        data: { row, collapsed: marks.collapsed.has(fileId), viewed: marks.viewed.has(fileId) },
      });
      places.set(row.id, { type: "file", key: row.id });
      index += 1;
      continue;
    }
    if (marks.collapsed.has(fileId)) {
      index += 1;
      continue;
    }
    if (!isLineRow(row)) {
      const type = row.kind === "comment" ? "comment" : "note";
      items.push({ type, key: row.id, data: { row } });
      index += 1;
      continue;
    }
    const lines: LineRow[] = [];
    // A comment follows its line in the rows, but here it goes under the pair holding that line.
    const comments = new Map<string, NativeReviewDiffRow[]>();
    for (let next = rows[index]; next !== undefined; next = rows[++index]) {
      if (isLineRow(next)) lines.push(next);
      else if (next.kind === "comment") {
        const lineId = lines.at(-1)!.id;
        comments.set(lineId, [...(comments.get(lineId) ?? []), next]);
      } else break;
    }
    for (const { left, right } of pairSplitDiffRows(lines)) {
      const ids = new Set([left, right].flatMap((line) => (line === null ? [] : [line.id])));
      const key = [...ids].join("|");
      items.push({
        type: "pair",
        key,
        data: {
          left,
          right,
          numberWidth,
        },
      });
      for (const id of ids) {
        places.set(id, { type: "pair", key });
        for (const comment of comments.get(id) ?? [])
          items.push({ type: "comment", key: comment.id, data: { row: comment } });
      }
    }
  }
  return { items, places };
}

/**
 * The diff with the old file beside the new one. The native diff surface draws a single column,
 * so this one is a list of text rows: long lines wrap and code has no syntax colors.
 */
export function SplitDiffView(
  props: SplitDiffState & {
    readonly data: NativeReviewDiffData;
    readonly collapsedFileIds: ReadonlyArray<string>;
    readonly viewedFileIds: ReadonlyArray<string>;
    readonly scrollTarget: ReviewDiffScrollTarget | null;
    /** Clearance above the first row, e.g. for a floating search bar. */
    readonly extraTopInset: number;
    readonly extraBottomInset: number;
    /** Null when every file is loaded. */
    readonly more: { readonly busy: boolean; readonly error: string | null } | null;
    readonly refreshing: boolean;
    readonly onPullToRefresh: () => void;
  },
) {
  const theme = useTheme();
  const insets = useSafeArea("left", "right");
  const keyboardInset = useKeyboardInset();
  const bottomPadding = useListBottomPadding(16 + Math.max(props.extraBottomInset, keyboardInset));
  const [source] = useState(
    () =>
      new ListDataSource<Rows>({
        isContentEqualByType: {
          file: ({ data: a }, { data: b }) =>
            a.row === b.row && a.collapsed === b.collapsed && a.viewed === b.viewed,
          note: ({ data: a }, { data: b }) => a.row === b.row,
          pair: ({ data: a }, { data: b }) =>
            a.left === b.left && a.right === b.right && a.numberWidth === b.numberWidth,
          comment: ({ data: a }, { data: b }) =>
            a.row.commentTitle === b.row.commentTitle &&
            a.row.commentText === b.row.commentText &&
            a.row.commentRangeLabel === b.row.commentRangeLabel,
          more: ({ data: a }, { data: b }) => a.busy === b.busy && a.error === b.error,
        },
      }),
  );
  const collapsedKey = props.collapsedFileIds.join("\n");
  const viewedKey = props.viewedFileIds.join("\n");
  const { items, places } = useMemo(
    () =>
      splitItems(props.data.rows, {
        collapsed: new Set(collapsedKey.split("\n")),
        viewed: new Set(viewedKey.split("\n")),
      }),
    [props.data.rows, collapsedKey, viewedKey],
  );
  const moreBusy = props.more?.busy;
  const moreError = props.more?.error ?? null;
  // The native List owns its rows outside React.
  useEffect(() => {
    source.replaceData(
      moreBusy === undefined
        ? items
        : [...items, { type: "more", key: "more", data: { busy: moreBusy, error: moreError } }],
    );
  }, [source, items, moreBusy, moreError]);
  const { scrollTarget } = props;
  const place = scrollTarget ? places.get(scrollTarget.rowId) : undefined;
  return (
    <SplitDiffContext.Provider value={props}>
      <List
        dataSource={source}
        renderers={renderers}
        estimatedItemSize={22}
        contentPadding={{
          top: props.extraTopInset,
          left: insets.left,
          right: insets.right,
          bottom: bottomPadding,
        }}
        refreshControl={{ refreshing: props.refreshing, onRefresh: props.onPullToRefresh }}
        // The list scrolls when its anchor changes, so asking for the same row again nudges it.
        {...(scrollTarget && place
          ? {
              anchorItem: {
                ...place,
                alignment:
                  (place.type === "file" ? 0 : 0.3) + (scrollTarget.request % 2 === 0 ? 0 : 0.001),
              },
            }
          : {})}
        layout={{ flex: 1 }}
        style={{ background: theme.codeBackground }}
      />
    </SplitDiffContext.Provider>
  );
}
