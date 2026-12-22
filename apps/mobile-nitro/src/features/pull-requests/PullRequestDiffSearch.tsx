import {
  type DiffRowMatch,
  diffSearchMarks,
  findInDiffRows,
} from "@t3tools/client-runtime/diff-rows";
import { msg } from "gt-i18n";
import { useMemo, useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import type { NativeReviewDiffRow } from "../review/nativeReviewDiffTypes.ts";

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

/** Floats at the top of the diff while searching, above the reach of the keyboard. */
export function PullRequestDiffSearchBar(props: {
  readonly search: ReturnType<typeof usePullRequestDiffSearch>;
  /** Files are still being read, so the count can grow. */
  readonly loading: boolean;
}) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("top", "right");
  const { query, step, index, count } = props.search;
  if (query === "") return null;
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
          {count === 0
            ? props.loading
              ? m(msg("Searching…"))
              : m(msg("No matches"))
            : m(msg`${{ position: index + 1 }} of ${{ total: count }}`)}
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
