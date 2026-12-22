import {
  areAllVisibleThreadsSelected,
  beginThreadSelectionDelete,
  enterThreadSelection,
  exitThreadSelection,
  finishThreadSelectionDelete,
  IDLE_THREAD_SELECTION,
  toggleSelectAllThreads,
  toggleThreadSelection,
  type ThreadSelectionState,
} from "@t3tools/client-runtime/state/thread-selection";
import { pullRequestCloseBatchPrompt } from "@t3tools/client-runtime/pull-request-list-actions";
import * as Haptics from "expo-haptics";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { useHardwareBack } from "../../lib/backHandler";
import { cn } from "../../lib/cn";
import { useStableCallback } from "../../lib/useStableCallback";
import { useSuppressAndroidHomeFab } from "../home/FabScrollContext";
import {
  useHardwareKeyboardCommand,
  type HardwareKeyboardCommand,
} from "../keyboard/hardwareKeyboardCommands";
import { scopedPullRequestListKey, type EnvironmentPullRequestListEntry } from "./pullRequestList";

const NO_KEYS: ReadonlySet<string> = new Set();
const DISMISS_COMMANDS: readonly HardwareKeyboardCommand[] = ["back", "paletteDismiss"];
const NO_COMMANDS: readonly HardwareKeyboardCommand[] = [];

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
  const gt = useGT();
  const m = useMessages();
  const { scope, closable } = input;
  const [state, setState] = useState<{
    readonly scope: string;
    readonly selection: ThreadSelectionState;
  }>({ scope, selection: IDLE_THREAD_SELECTION });
  const selection = state.scope === scope ? state.selection : IDLE_THREAD_SELECTION;
  const update = (change: (current: ThreadSelectionState) => ThreadSelectionState) =>
    setState((held) => ({
      scope,
      selection: change(held.scope === scope ? held.selection : IDLE_THREAD_SELECTION),
    }));

  const selecting = selection.active;
  const busy = selection.active && selection.phase === "deleting";
  const selectedKeys = selection.active ? selection.selectedKeys : NO_KEYS;
  const keys = closable.map(scopedPullRequestListKey);
  const selected = closable.filter((entry) => selectedKeys.has(scopedPullRequestListKey(entry)));

  const cancel = useStableCallback(() => {
    if (!busy) update(exitThreadSelection);
  });
  const start = useStableCallback((entry?: EnvironmentPullRequestListEntry) => {
    if (busy) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    update(() => enterThreadSelection(entry && scopedPullRequestListKey(entry)));
  });
  const toggle = useStableCallback((entry: EnvironmentPullRequestListEntry) => {
    if (busy) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    update((current) => toggleThreadSelection(current, scopedPullRequestListKey(entry)));
  });
  const close = async () => {
    update(beginThreadSelectionDelete);
    const closed = new Set((await input.onClose(selected)).map(scopedPullRequestListKey));
    // The list may show something else by now, which already ended this selection.
    setState((held) =>
      held.scope === scope
        ? { scope, selection: finishThreadSelectionDelete(held.selection, closed) }
        : held,
    );
  };

  useSuppressAndroidHomeFab(selecting);
  useHardwareBack(selecting, () => {
    cancel();
    return true;
  });
  const dismiss = useStableCallback(() => {
    cancel();
    return true;
  });
  useHardwareKeyboardCommand(selecting ? DISMISS_COMMANDS : NO_COMMANDS, dismiss);

  return {
    selecting,
    selectedKeys,
    start,
    toggle,
    cancel,
    bar: selecting ? (
      <PullRequestSelectionBar
        // Rows leave the open list as they close, so the count holds still until all are done.
        count={busy ? selectedKeys.size : selected.length}
        busy={busy}
        canSelectAll={closable.length > 0}
        allSelected={areAllVisibleThreadsSelected(selection, keys)}
        onCancel={cancel}
        onToggleAll={() => update((current) => toggleSelectAllThreads(current, keys))}
        onClose={() => {
          const prompt = pullRequestCloseBatchPrompt(selected, m);
          void Dialog.confirm({
            ...prompt,
            confirmText: gt({ context: "verb, close pull requests" })`Close`,
            destructive: true,
            onConfirm: () => void close(),
          });
        }}
      />
    ) : null,
  };
}

function PullRequestSelectionBar(props: {
  readonly count: number;
  readonly busy: boolean;
  readonly canSelectAll: boolean;
  readonly allSelected: boolean;
  readonly onCancel: () => void;
  readonly onToggleAll: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { count, busy } = props;
  const toggleDisabled = busy || !props.canSelectAll;
  const toggleLabel = props.allSelected ? gt`Deselect all` : gt`Select all`;
  return (
    <GlassSurface style={{ borderRadius: 28 }}>
      <View className="flex-row items-center gap-1 p-1.5">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Cancel selection`}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          hitSlop={4}
          onPress={props.onCancel}
          className={cn(
            "h-10 w-10 items-center justify-center rounded-full active:bg-subtle",
            busy && "opacity-45",
          )}
        >
          <SymbolView
            name="xmark"
            size={16}
            tintColorClassName="accent-icon"
            type="monochrome"
            weight="semibold"
          />
        </Pressable>
        <View className="min-w-0 flex-1" accessibilityLiveRegion="polite">
          <AppText
            textRole="footnote"
            numberOfLines={1}
            className="font-t3-semibold text-foreground"
          >
            {count === 0
              ? gt`Select pull requests`
              : gt`${plural(
                  { count },
                  {
                    one: part`${{ count }} selected`,
                    other: part`${{ count }} selected`,
                  },
                )}`}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={toggleLabel}
          accessibilityState={{ disabled: toggleDisabled }}
          disabled={toggleDisabled}
          hitSlop={4}
          onPress={props.onToggleAll}
          className={cn(
            "min-h-10 shrink items-center justify-center rounded-full px-2.5 active:bg-subtle",
            toggleDisabled && "opacity-45",
          )}
        >
          <AppText
            textRole="footnote"
            numberOfLines={1}
            className="font-t3-medium text-primary-text"
          >
            {toggleLabel}
          </AppText>
        </Pressable>
        <Button
          tone="danger"
          size="compact"
          label={busy ? gt`Closing…` : gt`Close (${{ count }})`}
          disabled={count === 0}
          loading={busy}
          onPress={props.onClose}
        />
      </View>
    </GlassSurface>
  );
}
