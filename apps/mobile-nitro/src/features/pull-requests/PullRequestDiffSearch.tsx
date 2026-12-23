import {
  type DiffRowMatch,
  diffSearchMarks,
  findInDiffRows,
} from "@t3tools/client-runtime/diff-rows";
import { msg } from "gt-i18n";
import { useMemo, useState } from "react";
import { Platform } from "nitro-ui-core";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { usePaneControls } from "../../navigation/paneControls.ts";
import { useIOSChromePosture } from "../../ui/chromePosture.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import type { NativeReviewDiffRow } from "../review/nativeReviewDiffTypes.ts";
import { useShortWindow } from "./useShortWindow.ts";

/** The floating bar's height with its gap above and below. */
const SEARCH_BAR_CLEARANCE = 60;

/** Finds text in the diff's lines, folded files included, and walks from one match to the next. */
export function usePullRequestDiffSearch(
  rows: ReadonlyArray<NativeReviewDiffRow>,
  onShow: (row: { readonly id: string; readonly fileId?: string | undefined }) => void,
) {
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<DiffRowMatch | null>(null);
  const matches = useMemo(() => findInDiffRows(rows, query), [rows, query]);
  const index = matches.findIndex(
    (match) => match.rowId === current?.rowId && match.start === current.start,
  );
  const show = (match: DiffRowMatch | undefined) => {
    setCurrent(match ?? null);
    if (match) onShow({ id: match.rowId, fileId: match.fileId });
  };
  /** Shows the first match from the current one on, or from `fromFileId` when there is none. */
  const find = (text: string, fromFileId: string | null) => {
    if (text === query) return;
    setQuery(text);
    const found = findInDiffRows(rows, text);
    const from = rows.findIndex((row) =>
      current ? row.id === current.rowId : row.kind === "file" && row.fileId === fromFileId,
    );
    show(found.find((match) => match.rowIndex >= from) ?? found[0]);
  };
  const step = (delta: 1 | -1) => {
    if (matches.length === 0) return;
    const next = index < 0 ? (delta === 1 ? 0 : matches.length - 1) : index + delta;
    show(matches[(next + matches.length) % matches.length]);
  };
  const marks = useMemo(
    () => (matches.length === 0 ? null : diffSearchMarks(matches, index)),
    [matches, index],
  );
  return { query, find, step, index, count: matches.length, marks };
}

function StepButton(props: {
  readonly icon: string;
  readonly enabled: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      disabled={!props.enabled}
      layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={props.icon} size={15} color={props.enabled ? theme.foreground : theme.tertiary} />
    </Pressable>
  );
}

/**
 * Where the diff shows its place among the matches: a bar floating over the top of the code, or the
 * navigation bar on an iPhone held landscape, where the keyboard leaves two or three lines of code.
 */
export function usePullRequestDiffSearchControls(
  search: ReturnType<typeof usePullRequestDiffSearch>,
  /** Files are still being read, so the count can grow. */
  loading: boolean,
) {
  const m = useMessages();
  const inPane = usePaneControls() !== null;
  const shortWindow = useShortWindow();
  const posture = useIOSChromePosture();
  const { query, step, index, count } = search;
  if (query === "") return { header: null, bar: null, clearance: 0 };
  const status =
    count > 0
      ? m(msg`${{ position: index + 1 }} of ${{ total: count }}`)
      : loading
        ? m(msg("Searching…"))
        : m(msg("No matches"));
  // Android's search field takes the bar's place, and a Duo's rail folds its buttons into a menu.
  if (Platform.OS === "ios" && posture === "phone" && shortWindow && !inPane) {
    const header = {
      title: { text: status },
      actions: {
        items:
          count === 0
            ? []
            : [
                { id: "previous", title: m(msg("Previous match")), systemImage: "chevron.up" },
                { id: "next", title: m(msg("Next match")), systemImage: "chevron.down" },
              ],
        onSelect: (id: string) => step(id === "previous" ? -1 : 1),
      },
    };
    return { header, bar: null, clearance: 0 };
  }
  return {
    header: null,
    bar: <SearchBar status={status} count={count} step={step} loading={loading} />,
    clearance: SEARCH_BAR_CLEARANCE,
  };
}

function SearchBar(props: {
  readonly status: string;
  readonly count: number;
  readonly step: (delta: 1 | -1) => void;
  readonly loading: boolean;
}) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("top", "right");
  const { count, step } = props;
  return (
    <View
      layout={{
        position: "absolute",
        top: insets.top + 8,
        right: insets.right + 8,
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: 16,
        paddingRight: 4,
        paddingTop: 2,
        paddingBottom: 2,
      }}
      style={{ background: theme.groupedCard, cornerRadius: 22 }}
    >
      <View layout={{ paddingRight: 4 }}>
        <Text fontSize={14} fontWeight="medium" color={theme.foreground} numberOfLines={1}>
          {props.status}
        </Text>
        {props.loading && count > 0 ? (
          <Text fontSize={11} color={theme.secondary} numberOfLines={1}>
            {m(msg("Loading more files…"))}
          </Text>
        ) : null}
      </View>
      <StepButton icon="chevron.up" enabled={count > 0} onPress={() => step(-1)} />
      <StepButton icon="chevron.down" enabled={count > 0} onPress={() => step(1)} />
    </View>
  );
}
