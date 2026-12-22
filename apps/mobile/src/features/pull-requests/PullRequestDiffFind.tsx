import {
  type DiffRowMatch,
  diffSearchMarks,
  findInDiffRows,
} from "@t3tools/client-runtime/diff-rows";
import { useGT } from "gt-react-native";
import { use, useMemo, useRef, useState } from "react";
import { type TextInputInstance, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { SearchField } from "../../components/ui/SearchField";
import { useHardwareBack } from "../../lib/backHandler";
import {
  supportsNativeReviewDiffTools,
  type NativeReviewDiffRow,
} from "../diffs/nativeReviewDiffSurface";
import { PullRequestPaneShownContext } from "./pullRequestPaneContext";

/** Finds text in the loaded diff's lines, folded files included. */
export function usePullRequestDiffFind(
  rows: ReadonlyArray<NativeReviewDiffRow>,
  onShow: (match: Pick<DiffRowMatch, "rowId" | "fileId" | "start">) => void,
) {
  const [supported] = useState(supportsNativeReviewDiffTools);
  const [active, setActive] = useState(false);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<DiffRowMatch | null>(null);
  const matches = useMemo(() => findInDiffRows(rows, query), [rows, query]);
  const index = matches.findIndex(
    (match) => match.rowId === current?.rowId && match.start === current.start,
  );
  const show = (match: DiffRowMatch | undefined) => {
    setCurrent(match ?? null);
    if (match) onShow(match);
  };
  return {
    supported,
    active,
    query,
    index,
    count: matches.length,
    marksJson: useMemo(
      () => (supported ? JSON.stringify(diffSearchMarks(matches, index)) : undefined),
      [supported, matches, index],
    ),
    open: () => setActive(true),
    close: () => {
      setActive(false);
      setQuery("");
      setCurrent(null);
    },
    /** Shows the first match from the current one on, or from `fileId` when there is none. */
    find: (text: string, fileId: string | undefined) => {
      setQuery(text);
      const found = findInDiffRows(rows, text);
      const from = rows.findIndex((row) =>
        current ? row.id === current.rowId : row.kind === "file" && row.fileId === fileId,
      );
      show(found.find((match) => match.rowIndex >= from) ?? found[0]);
    },
    step: (delta: 1 | -1) => {
      if (matches.length === 0) return;
      const next = index < 0 ? (delta === 1 ? 0 : matches.length - 1) : index + delta;
      show(matches[(next + matches.length) % matches.length]);
    },
  };
}

export function PullRequestDiffFindBar(props: {
  readonly find: ReturnType<typeof usePullRequestDiffFind>;
  readonly visibleFileId: string | undefined;
  /** Files are still being read, so the count can grow. */
  readonly loading: boolean;
}) {
  const gt = useGT();
  const inputRef = useRef<TextInputInstance>(null);
  const { query, index, count, step, close } = props.find;
  useHardwareBack(use(PullRequestPaneShownContext), () => {
    close();
    return true;
  });
  return (
    <View className="flex-row items-center px-3">
      <SearchField
        inputRef={inputRef}
        accessibilityLabel={gt`Find in diff`}
        clearAccessibilityLabel={gt`Clear search`}
        placeholder={gt`Find in diff`}
        value={query}
        onChangeText={(text) => props.find.find(text, props.visibleFileId)}
        onSubmit={() => step(1)}
      />
      {query ? (
        <Text
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          className="ml-2 text-xs text-foreground-muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {count
            ? gt`${{ position: index + 1 }} of ${{ total: count }}`
            : props.loading
              ? gt`Searching…`
              : gt`No matches`}
        </Text>
      ) : null}
      <IconButton
        icon="chevron.up"
        accessibilityLabel={gt`Previous match`}
        disabled={!count}
        onPress={() => step(-1)}
      />
      <IconButton
        icon="chevron.down"
        accessibilityLabel={gt`Next match`}
        disabled={!count}
        onPress={() => step(1)}
      />
      <IconButton icon="xmark" accessibilityLabel={gt`Close find`} onPress={close} />
    </View>
  );
}
