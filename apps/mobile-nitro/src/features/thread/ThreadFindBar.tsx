import type { OrchestrationV2SearchThreadInput, ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { msg } from "gt-i18n";
import { Text, TextInput, type TextInputRef, View } from "nitro-ui-renderer";
import { useEffect, useRef, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { useOptionalAtomValue } from "../../state/optionalAtom.ts";
import { orchestrationEnvironment } from "../../state/orchestration.ts";
import { useDebouncedValue } from "../../state/threadList.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { useTextRoles } from "../../ui/typography.ts";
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

/** The bar's height, which the timeline adds to its top padding so a match lands below it. */
export function useThreadFindBarHeight(): number {
  const roles = useTextRoles();
  return BAR_PADDING * 2 + FIND_CONTROL_SIZE + statusLineHeight(roles("caption"));
}

const statusLineHeight = (fontSize: number) => Math.ceil(fontSize * 1.4) + 2;

/** Mounted only while find is open, so reading the top safe area never runs during scroll. */
export function ThreadFindBar(props: {
  readonly find: ReturnType<typeof useThreadFind>;
  readonly left: number;
  readonly right: number;
  readonly onClose: () => void;
}) {
  const { find } = props;
  const theme = useTheme();
  const m = useMessages();
  const roles = useTextRoles();
  const { top } = useSafeArea("top");
  const inputRef = useRef<TextInputRef | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, []);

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
      <View layout={{ flexDirection: "row", alignItems: "center", height: FIND_CONTROL_SIZE }}>
        <Icon name="magnifyingglass" size={15} color={theme.muted} />
        <TextInput
          ref={inputRef}
          defaultValue={find.query}
          placeholder={m(msg("Find in thread"))}
          onTextChanged={(change) => find.setQuery(change.text)}
          layout={{ flex: 1, height: 34, marginLeft: 6 }}
        />
        {find.query.length === 0 ? null : (
          <FindControl
            icon="xmark.circle.fill"
            label={m(msg("Clear search"))}
            color={theme.muted}
            onPress={() => {
              inputRef.current?.setText("");
              find.setQuery("");
              inputRef.current?.focus();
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
        layout={{ height: statusLineHeight(roles("caption")), paddingLeft: 21 }}
      >
        {status}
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
      <Icon name={props.icon} size={16} color={props.color} />
      <MenuOverlay
        items={[]}
        onSelect={NOOP_SELECT}
        onPress={props.onPress}
        accessibilityTitle={props.label}
      />
    </View>
  );
}
