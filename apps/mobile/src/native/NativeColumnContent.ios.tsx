import { HeaderHeightContext } from "@react-navigation/elements";
import { use, useState, type ReactNode } from "react";
import { View, type ColorValue } from "react-native";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { NativeColumnLayoutMetricsContext } from "./native-layout-metrics";
import type { NativeLayoutMetrics } from "../lib/reserved-regions";
import { NativeLayoutObserver } from "./NativeLayoutObserver";
import {
  NativeWorkspaceTabActivityContext,
  WorkspaceColumnMetricsContext,
} from "./v5-workspace-context";

export function NativeColumnContent(props: {
  readonly children: ReactNode;
  readonly primary?: boolean;
  readonly insetHorizontally?: boolean;
  readonly backgroundColor?: ColorValue;
  /** Shares this column's metrics across workspace tabs; see `WorkspaceColumnMetricsContext`. */
  readonly column?: string;
  /**
   * Keeps the insets and metrics the column had, while its page is held at its width under a
   * maximized inspector: UIKit reserves the inspector in this column's safe area, which would
   * inset the page to nothing.
   */
  readonly frozen?: boolean;
}) {
  const tabActivity = use(NativeWorkspaceTabActivityContext);
  const shared = use(WorkspaceColumnMetricsContext);
  const [measured, setMeasured] = useState<NativeLayoutMetrics | null>(null);
  const onMetrics = (next: NativeLayoutMetrics) => {
    // A hidden tab's insets lack the bars UIKit lays out only for the selected tab.
    if (tabActivity && !tabActivity.isActive()) return;
    setMeasured(next);
    if (props.column !== undefined) shared?.publish(props.column, next);
  };
  const metrics = usePinned(
    measured ?? (props.column === undefined ? null : (shared?.byColumn.get(props.column) ?? null)),
    props.frozen === true,
  );
  return (
    <View
      className={props.primary ? "flex-1 bg-drawer" : "flex-1 bg-screen"}
      style={
        props.backgroundColor === undefined ? undefined : { backgroundColor: props.backgroundColor }
      }
    >
      <SafeAreaProvider style={{ flex: 1 }}>
        <ColumnSafeArea
          insetHorizontally={props.insetHorizontally !== false}
          frozen={props.frozen === true}
        >
          {/* Observe the inset body. UIKit can reserve other columns in its safe area. */}
          <View style={{ flex: 1 }}>
            <NativeLayoutObserver onChange={onMetrics} />
            <NativeColumnLayoutMetricsContext value={metrics}>
              <HeaderHeightContext value={metrics?.safeArea.top ?? undefined}>
                {props.children}
              </HeaderHeightContext>
            </NativeColumnLayoutMetricsContext>
          </View>
        </ColumnSafeArea>
      </SafeAreaProvider>
    </View>
  );
}

/** The value it had when `frozen` turned on, until it turns off. */
function usePinned<T>(value: T, frozen: boolean): T {
  const [pinned, setPinned] = useState<{ readonly value: T } | null>(null);
  if (frozen && pinned === null) setPinned({ value });
  if (!frozen && pinned !== null) setPinned(null);
  return frozen && pinned !== null ? pinned.value : value;
}

/** The column's side insets; frozen, the ones it had, as padding the native view doesn't update. */
function ColumnSafeArea(props: {
  readonly insetHorizontally: boolean;
  readonly frozen: boolean;
  readonly children: ReactNode;
}) {
  const insets = usePinned(useSafeAreaInsets(), props.frozen);
  const pinned = props.insetHorizontally && props.frozen;
  return (
    <SafeAreaView
      edges={props.insetHorizontally && !props.frozen ? ["left", "right"] : []}
      style={
        pinned ? { flex: 1, paddingLeft: insets.left, paddingRight: insets.right } : { flex: 1 }
      }
    >
      {props.children}
    </SafeAreaView>
  );
}
