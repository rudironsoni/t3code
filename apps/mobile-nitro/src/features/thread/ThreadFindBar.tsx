import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2SearchThreadInput } from "@t3tools/contracts/orchestrationV2";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { Text, TextInput, type TextInputRef, View, type ViewRef } from "nitro-ui-renderer";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { useOptionalAtomValue } from "../../state/optionalAtom.ts";
import { orchestrationEnvironment } from "../../state/orchestration.ts";
import { useDebouncedValue } from "../../state/threadList.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { useTextRoles, useTextScale } from "../../ui/typography.ts";
import { workflowQueryError } from "../workflows/WorkflowStepCard.tsx";

const FIND_CONTROL_SIZE = 44;
const BAR_PADDING = 4;
const NOOP_SELECT = () => {};
const emptySearch = { query: "", navigation: null };

/** apps/mobile's useThreadFind: the thread's server-side find, stepped from the shown match. */
export function useThreadFind(thread: ScopedThreadRef | null) {
  const m = useMessages();
  const theme = useTheme().appearance;
  const [search, setSearch] = useState<{
    query: string;
    navigation: Pick<OrchestrationV2SearchThreadInput, "start" | "offset"> | null;
  }>(emptySearch);
  if (thread === null && search !== emptySearch) setSearch(emptySearch);

  const query = search.query.trim();
  const debounced = useDebouncedValue(query, 180);
  const atom =
    thread !== null && query === debounced && query.length > 0
      ? orchestrationEnvironment.threadFind({
          environmentId: thread.environmentId,
          input: { threadId: thread.threadId, query, theme, ...search.navigation },
        })
      : null;
  const response = useOptionalAtomValue(atom);
  // Only a settled success answers the current query and step.
  const answer =
    response !== null && AsyncResult.isSuccess(response) && !response.waiting
      ? response.value
      : null;
  // A step keeps the shown match until its answer lands, so the feed does not drop the match.
  const resultKey =
    thread === null || query.length === 0
      ? null
      : `${thread.environmentId}\0${thread.threadId}\0${query}`;
  const [shown, setShown] = useState<{ key: string | null; result: typeof answer } | null>(null);
  if (thread === null && shown !== null) setShown(null);
  if (answer !== null && shown?.result !== answer) setShown({ key: resultKey, result: answer });
  const result = shown !== null && shown.key === resultKey ? shown.result : null;
  const error =
    response !== null && AsyncResult.isFailure(response)
      ? workflowQueryError(response.cause, m)
      : null;
  return {
    query: search.query,
    pending: query.length > 0 && answer === null && error === null,
    error,
    result,
    setQuery: (value: string) => setSearch({ query: value.slice(0, 200), navigation: null }),
    step: (offset: number) => {
      if (!result?.match || result.totalMatches < 2) return;
      const { entryId, occurrence } = result.match;
      setSearch({ query: search.query, navigation: { start: { entryId, occurrence }, offset } });
    },
  };
}

/** Mounted only while find is open, so reading the top safe area never runs during scroll. */
export function ThreadFindBar(props: {
  readonly find: ReturnType<typeof useThreadFind>;
  readonly left: number;
  readonly right: number;
  readonly field: TextInputRef | null;
  /** Receives the search field, which the screen's KeyboardInset yields to. Keep it stable. */
  readonly fieldRef: (field: TextInputRef | null) => void;
  /** The bar's drawn height, which pads the timeline so a match lands below the bar. */
  readonly onHeightChange: (height: number) => void;
  readonly onClose: () => void;
}) {
  const { field, find, onHeightChange } = props;
  const theme = useTheme();
  const m = useMessages();
  const roles = useTextRoles();
  const iconScale = Math.min(useTextScale(), 1.5);
  const { top } = useSafeArea("top");
  useEffect(() => {
    const timer = setTimeout(() => field?.focus(), 60);
    return () => clearTimeout(timer);
  }, [field]);
  const bar = useRef<ViewRef | null>(null);
  // Each commit is laid out before its layout effects run, so the frame is already current.
  useLayoutEffect(() => {
    const height = bar.current?.getFrame().height;
    if (height) onHeightChange(height);
  });

  const canStep = (find.result?.totalMatches ?? 0) > 1;
  const status =
    find.error !== null
      ? find.error
      : find.result === null
        ? find.pending
          ? m(msg("Searching…"))
          : ""
        : find.result.totalMatches === 0
          ? m(msg("No matches"))
          : m(
              msg`${{ current: find.result.activeIndex + 1 }} of ${{ total: find.result.totalMatches }}`,
            );
  return (
    <View
      ref={bar}
      layout={{
        position: "absolute",
        top,
        left: props.left,
        right: props.right,
        paddingLeft: 8,
        paddingRight: 4,
        paddingTop: BAR_PADDING,
        paddingBottom: BAR_PADDING,
      }}
      style={{ background: theme.screen }}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", minHeight: FIND_CONTROL_SIZE }}>
        <Icon name="magnifyingglass" size={15 * iconScale} color={theme.muted} />
        <TextInput
          ref={props.fieldRef}
          defaultValue={find.query}
          placeholder={m(msg("Find in thread"))}
          onTextChanged={(change) => find.setQuery(change.text)}
          autoCorrect={false}
          returnKeyType="search"
          blurOnSubmit
          layout={{ flex: 1, marginLeft: 6 }}
        />
        {find.query.length === 0 ? null : (
          <FindControl
            icon="xmark.circle.fill"
            label={m(msg("Clear search"))}
            color={theme.muted}
            onPress={() => {
              field?.setText("");
              find.setQuery("");
              field?.focus();
            }}
          />
        )}
        <FindControl
          icon="chevron.up"
          label={m(msg("Previous match"))}
          color={theme.icon}
          dimmed={!canStep}
          onPress={() => find.step(-1)}
        />
        <FindControl
          icon="chevron.down"
          label={m(msg("Next match"))}
          color={theme.icon}
          dimmed={!canStep}
          onPress={() => find.step(1)}
        />
        <FindControl
          icon="xmark"
          label={m(msg("Close search"))}
          color={theme.icon}
          onPress={props.onClose}
        />
      </View>
      <Text
        fontSize={roles("caption")}
        color={find.error === null ? theme.secondary : theme.danger}
        numberOfLines={1}
        layout={{ paddingLeft: 15 * iconScale + 6 }}
      >
        {/* A blank line holds the space, so the first result does not move the list. */}
        {status || "\u00a0"}
      </Text>
    </View>
  );
}

function FindControl(props: {
  readonly icon: string;
  readonly label: string;
  readonly color: string;
  readonly dimmed?: boolean;
  readonly onPress: () => void;
}) {
  const iconScale = Math.min(useTextScale(), 1.5);
  return (
    <View
      layout={{
        width: FIND_CONTROL_SIZE,
        height: FIND_CONTROL_SIZE,
        alignItems: "center",
        justifyContent: "center",
      }}
      style={{ opacity: props.dimmed ? 0.4 : 1 }}
    >
      <Icon name={props.icon} size={16 * iconScale} color={props.color} />
      <MenuOverlay
        items={[]}
        onSelect={NOOP_SELECT}
        onPress={props.onPress}
        accessibilityTitle={props.label}
      />
    </View>
  );
}
