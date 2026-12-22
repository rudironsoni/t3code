import { pullRequestCloseBatchPrompt } from "@t3tools/client-runtime/pull-request-list-actions";
import {
  areAllVisibleThreadsSelected,
  beginThreadSelectionDelete,
  enterThreadSelection,
  exitThreadSelection,
  finishThreadSelectionDelete,
  IDLE_THREAD_SELECTION,
  type ThreadSelectionState,
  toggleSelectAllThreads,
  toggleThreadSelection,
} from "@t3tools/client-runtime/state/thread-selection";
import { msg, part, plural } from "gt-i18n";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { Application, Text, View } from "nitro-ui-renderer";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { useIsFocused } from "../../lib/screenState.ts";
import type { DetailRoutes } from "../../routes.ts";
import { useFloatingBottom } from "../../ui/bottomInsets.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { confirmAction, impactHaptic } from "../../ui/uikit.ts";
import {
  type HardwareKeyboardCommand,
  useHardwareKeyboardCommand,
} from "../keyboard/hardwareKeyboardCommands.ts";
import { type EnvironmentPullRequestListEntry, pullRequestListKey } from "./pullRequestList.ts";

const NO_KEYS: ReadonlySet<string> = new Set();
const DISMISS_COMMANDS: readonly HardwareKeyboardCommand[] = ["back", "paletteDismiss"];
const NO_COMMANDS: readonly HardwareKeyboardCommand[] = [];
const BAR_HEIGHT = 54;

export const pullRequestSelectionKey = (entry: EnvironmentPullRequestListEntry) =>
  `${entry.environmentId}:${pullRequestListKey(entry)}`;

const isClosing = (selection: ThreadSelectionState) =>
  selection.active && selection.phase === "deleting";

/** Picks several open pull requests to close together. */
export function usePullRequestSelection(input: {
  /** What the list shows; a selection ends when it changes. */
  readonly scope: string;
  readonly closable: readonly EnvironmentPullRequestListEntry[];
  /** Resolves to the entries that closed. */
  readonly onClose: (
    entries: readonly EnvironmentPullRequestListEntry[],
  ) => Promise<readonly EnvironmentPullRequestListEntry[]>;
}) {
  const m = useMessages();
  const { scope, closable } = input;
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const focused = useIsFocused();
  const [clearance, setClearance] = useState(0);
  const [state, setState] = useState<{
    readonly scope: string;
    readonly selection: ThreadSelectionState;
  }>({ scope, selection: IDLE_THREAD_SELECTION });
  const selection = state.scope === scope ? state.selection : IDLE_THREAD_SELECTION;
  const update = useCallback(
    (change: (current: ThreadSelectionState) => ThreadSelectionState) =>
      setState((held) => {
        const current = held.scope === scope ? held.selection : IDLE_THREAD_SELECTION;
        return isClosing(current) ? held : { scope, selection: change(current) };
      }),
    [scope],
  );

  const selecting = selection.active;
  const busy = isClosing(selection);
  const selectedKeys = selection.active ? selection.selectedKeys : NO_KEYS;
  const keys = closable.map(pullRequestSelectionKey);
  const selected = closable.filter((entry) => selectedKeys.has(pullRequestSelectionKey(entry)));

  const cancel = useCallback(() => update(exitThreadSelection), [update]);
  const start = useCallback(
    (entry?: EnvironmentPullRequestListEntry) => {
      impactHaptic();
      update(() => enterThreadSelection(entry && pullRequestSelectionKey(entry)));
    },
    [update],
  );
  const toggle = useCallback(
    (entry: EnvironmentPullRequestListEntry) => {
      impactHaptic();
      update((current) => toggleThreadSelection(current, pullRequestSelectionKey(entry)));
    },
    [update],
  );
  const close = async () => {
    const confirmed = await confirmAction({
      ...pullRequestCloseBatchPrompt(selected, m),
      actionTitle: m(msg({ context: "verb, close pull requests" })`Close`),
      destructive: true,
    });
    if (!confirmed) return;
    update(beginThreadSelectionDelete);
    const closed = new Set((await input.onClose(selected)).map(pullRequestSelectionKey));
    // The list may show something else by now, which already ended this selection.
    setState((held) =>
      held.scope === scope
        ? { scope, selection: finishThreadSelectionDelete(held.selection, closed) }
        : held,
    );
  };

  useHardwareKeyboardCommand(selecting ? DISMISS_COMMANDS : NO_COMMANDS, () => {
    cancel();
    return true;
  });
  useLayoutEffect(() => {
    if (!focused || !selecting) return;
    navigation.setOptions({ onAndroidBackPress: cancel });
    return () => navigation.setOptions({ onAndroidBackPress: undefined });
  }, [cancel, focused, navigation, selecting]);

  return {
    selecting,
    selectedKeys,
    start,
    toggle,
    cancel,
    clearance,
    bar: selecting ? (
      <PullRequestSelectionBar
        // Rows leave the open list as they close, so the count holds still until all are done.
        count={busy ? selectedKeys.size : selected.length}
        busy={busy}
        canSelectAll={closable.length > 0}
        allSelected={areAllVisibleThreadsSelected(selection, keys)}
        onCancel={cancel}
        onToggleAll={() => update((current) => toggleSelectAllThreads(current, keys))}
        onClose={() => void close()}
        onClearanceChange={setClearance}
      />
    ) : null,
  };
}

function BarButton(props: { readonly title: string; readonly onPress: () => void }) {
  return (
    <MenuOverlay
      items={[]}
      onSelect={() => {}}
      onPress={props.onPress}
      accessibilityTitle={props.title}
    />
  );
}

function PullRequestSelectionBar(props: {
  readonly count: number;
  readonly busy: boolean;
  readonly canSelectAll: boolean;
  readonly allSelected: boolean;
  readonly onCancel: () => void;
  readonly onToggleAll: () => void;
  readonly onClose: () => void;
  readonly onClearanceChange: (clearance: number) => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const insets = useSafeArea("left", "right");
  const bottom = useFloatingBottom(12);
  const { count, busy, onClearanceChange } = props;
  const clearance = bottom + BAR_HEIGHT + 12;
  // Only the mounted bar can read the native floating offset
  useEffect(() => {
    onClearanceChange(clearance);
    return () => onClearanceChange(0);
  }, [clearance, onClearanceChange]);

  const toggleEnabled = !busy && props.canSelectAll;
  const toggleLabel = props.allSelected ? m(msg("Deselect all")) : m(msg("Select all"));
  const closeEnabled = !busy && count > 0;
  const closeLabel = busy ? m(msg("Closing…")) : m(msg`Close (${{ count }})`);
  return (
    <View
      layout={{
        position: "absolute",
        left: insets.left + 16,
        right: insets.right + 16,
        bottom,
        alignItems: "center",
      }}
    >
      <View
        layout={{
          width: "100%",
          maxWidth: 560,
          minHeight: BAR_HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          padding: 6,
          borderWidth: 1,
        }}
        style={{
          background: theme.composerSurface,
          borderColor: theme.composerBorder,
          cornerRadius: BAR_HEIGHT / 2,
          boxShadow: Application.supportsShadows
            ? [{ offsetX: 0, offsetY: 4, blurRadius: 16, color: theme.composerShadow }]
            : undefined,
        }}
      >
        <View
          layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          style={{ opacity: busy ? 0.45 : 1 }}
        >
          <Icon name="xmark" size={16} color={theme.icon} />
          {busy ? null : <BarButton title={m(msg("Cancel selection"))} onPress={props.onCancel} />}
        </View>
        <Text
          fontSize={14}
          fontWeight="semibold"
          color={theme.foreground}
          numberOfLines={1}
          iosRenderer="core-text"
          layout={{ flex: 1, minWidth: 0 }}
        >
          {count === 0
            ? m(msg("Select pull requests"))
            : m(
                msg`${plural({ count }, { one: part`${{ count }} selected`, other: part`${{ count }} selected` })}`,
              )}
        </Text>
        <View
          layout={{
            minHeight: 40,
            flexShrink: 1,
            paddingLeft: 10,
            paddingRight: 10,
            justifyContent: "center",
          }}
          style={{ opacity: toggleEnabled ? 1 : 0.45 }}
        >
          <Text
            fontSize={14}
            fontWeight="medium"
            color={theme.primaryText}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {toggleLabel}
          </Text>
          {toggleEnabled ? <BarButton title={toggleLabel} onPress={props.onToggleAll} /> : null}
        </View>
        <View
          layout={{
            minHeight: 40,
            flexShrink: 0,
            paddingLeft: 14,
            paddingRight: 14,
            justifyContent: "center",
          }}
          style={{
            background: closeEnabled ? theme.dangerBackground : theme.subtleStrong,
            cornerRadius: 20,
          }}
        >
          <Text
            fontSize={14}
            fontWeight="medium"
            color={closeEnabled ? theme.danger : theme.muted}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {closeLabel}
          </Text>
          {closeEnabled ? <BarButton title={closeLabel} onPress={props.onClose} /> : null}
        </View>
      </View>
    </View>
  );
}
