import type { ReviewCommentContext } from "@t3tools/client-runtime/review-comment-context";
import {
  buildReviewCommentContextRecord,
  buildReviewCommentTarget,
  getSelectedReviewCommentLines,
} from "@t3tools/shared/reviewCommentFormat";
import { msg } from "gt-i18n";
import { useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { usePaneControls } from "../../navigation/paneControls.ts";
import { randomUUID } from "../../platform/native.ts";
import { useFloatingBottom } from "../../ui/bottomInsets.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import type { NativeReviewDiffData } from "../review/nativeReviewDiffAdapter.ts";
import type { ThreadReviewCommentTarget } from "../review/reviewCommentSelection.ts";
import { useScreenSize } from "../thread/embedWidth.ts";

interface LineRange {
  readonly scope: string;
  /** The long-pressed line, which stays one end of the range. */
  readonly anchorRowId: string;
  readonly endRowId: string;
}

/**
 * Lines picked in a pull request's diff: a long press picks one, and a tap in the same file then
 * makes it a range. `scope` names the diff the lines are in; a selection from another reads as none.
 */
export function usePullRequestLineSelection(
  data: Pick<NativeReviewDiffData, "commentTargetsByRowId" | "rowIdByCommentLineId">,
  scope: string,
  pullRequestNumber: number,
  /** What an agent is told the lines came from. */
  sectionTitle: string,
) {
  const [picked, setPicked] = useState<LineRange | null>(null);
  const anchor =
    picked?.scope === scope ? data.commentTargetsByRowId.get(picked.anchorRowId) : undefined;
  const end = picked === null ? undefined : data.commentTargetsByRowId.get(picked.endRowId);
  const range: ThreadReviewCommentTarget | null =
    anchor === undefined || end === undefined || anchor.filePath !== end.filePath
      ? null
      : buildReviewCommentTarget(
          {
            sectionId: `pull-request:${pullRequestNumber}`,
            sectionTitle,
            filePath: anchor.filePath,
            lines: anchor.lines,
          },
          anchor.lineIndex,
          end.lineIndex,
        );
  return {
    range,
    selectedRowIds:
      range === null
        ? []
        : getSelectedReviewCommentLines(range).flatMap((line) => {
            const rowId = data.rowIdByCommentLineId.get(line.id);
            return rowId === undefined ? [] : [rowId];
          }),
    /** True when the press picked lines; false leaves it to the screen. */
    press: (rowId: string, gesture: "tap" | "longPress"): boolean => {
      const target = data.commentTargetsByRowId.get(rowId);
      if (target === undefined) return false;
      if (gesture === "longPress") {
        setPicked({ scope, anchorRowId: rowId, endRowId: rowId });
        return true;
      }
      if (picked === null || range === null || range.filePath !== target.filePath) return false;
      setPicked({ ...picked, endRowId: rowId });
      return true;
    },
    clear: () => setPicked(null),
  };
}

export type PullRequestLineSelection = ReturnType<typeof usePullRequestLineSelection>;

/** The first and last picked lines, with the text of them all. */
export function selectedLineEnds(range: ThreadReviewCommentTarget) {
  const lines = getSelectedReviewCommentLines(range);
  const first = lines[0];
  const last = lines.at(-1);
  return first === undefined || last === undefined
    ? null
    : { first, last, code: lines.map((line) => line.content).join("\n") };
}

/** The picked lines with their diff text, as a chip for a composer. */
export function selectedLinesContext(range: ThreadReviewCommentTarget): ReviewCommentContext {
  const record = buildReviewCommentContextRecord(range, "");
  return {
    id: randomUUID(),
    sectionId: record.sectionId,
    sectionTitle: record.sectionTitle,
    filePath: record.filePath,
    startIndex: record.startIndex,
    endIndex: record.endIndex,
    rangeLabel: record.rangeLabel,
    text: record.text,
    diff: record.diff,
    ...(record.fenceLanguage === undefined ? {} : { fenceLanguage: record.fenceLanguage }),
  };
}

/** Clearance a page needs below its last row while the bar floats over it. */
const LINE_SELECTION_BAR_CLEARANCE = 128;

/** Below this window height, a phone in landscape, a floating bar would cover most of the code. */
const COMPACT_HEIGHT = 500;

interface PickedLines {
  /** The picked lines, "+12 to +18". */
  readonly label: string;
  /** One line is picked, which a tap on another makes a range. */
  readonly single: boolean;
  readonly onClear: () => void;
  readonly actions: ReadonlyArray<{
    readonly label: string;
    readonly icon: string;
    readonly onPress: () => void;
  }>;
}

/**
 * Where a screen puts what can be done with its picked lines: a bar floating over the code, or the
 * screen's own header in a side panel or a short window, which have no room for one.
 */
export function useLineSelectionControls(picked: PickedLines | null) {
  const m = useMessages();
  const inPane = usePaneControls() !== null;
  const { height } = useScreenSize();
  if (picked === null) return { header: null, bar: null, clearance: 0 };
  // The bar's search field and filters give their place to the picked lines.
  const header = { search: undefined, filters: undefined };
  if (!inPane && height >= COMPACT_HEIGHT) {
    return {
      header,
      bar: <LineSelectionBar {...picked} />,
      clearance: LINE_SELECTION_BAR_CLEARANCE,
    };
  }
  const items = [
    { label: m(msg("Clear selection")), icon: "xmark", onPress: picked.onClear },
    ...picked.actions,
  ].map((action) => ({ ...action, id: action.icon, title: action.label }));
  // A side panel's bar has room for few buttons, so one stays and the menu takes the others.
  const buttons = inPane ? items.slice(-1) : items;
  const actionsHeader = {
    ...header,
    actions: {
      items: buttons.map(({ id, title, icon }) => ({ id, title, systemImage: icon })),
      onSelect: (id: string) => buttons.find((item) => item.id === id)?.onPress(),
    },
    ...(inPane && items.length > 1
      ? { menu: { title: picked.label, items: items.slice(0, -1) } }
      : {}),
  };
  return { header: actionsHeader, bar: null, clearance: 0 };
}

/** Floats over code while lines are picked, with what can be done with them. */
function LineSelectionBar(props: PickedLines) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("left", "right");
  const bottom = useFloatingBottom(12);
  return (
    <View
      layout={{
        position: "absolute",
        left: insets.left + 12,
        right: insets.right + 12,
        bottom,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        paddingLeft: 4,
        paddingRight: 6,
        paddingTop: 6,
        paddingBottom: 6,
      }}
      style={{ background: theme.groupedCard, cornerRadius: 26 }}
    >
      <View layout={{ flexGrow: 1, flexShrink: 1, minWidth: 150, flexDirection: "row", gap: 4 }}>
        <Pressable
          onPress={props.onClear}
          layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="xmark" size={15} color={theme.secondary} />
        </Pressable>
        <View layout={{ flex: 1, justifyContent: "center" }}>
          <Text fontSize={14} fontWeight="medium" color={theme.foreground} numberOfLines={1}>
            {props.label}
          </Text>
          {props.single ? (
            <Text fontSize={11} color={theme.secondary} numberOfLines={1}>
              {m(msg("Tap to extend"))}
            </Text>
          ) : null}
        </View>
      </View>
      <View layout={{ flexDirection: "row", gap: 8 }}>
        {props.actions.map((action) => (
          <Button
            key={action.label}
            label={action.label}
            icon={action.icon}
            tone="primary"
            compact
            onPress={action.onPress}
          />
        ))}
      </View>
    </View>
  );
}
