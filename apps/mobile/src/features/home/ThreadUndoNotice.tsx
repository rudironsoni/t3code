import { useAndroidFloatingTabs } from "../settings/appearance/AppearancePreferencesProvider";
import { type ReactNode, use, useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { part, plural, useGT } from "gt-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PaneContext } from "../../components/ui/Pane";
import { Toast } from "../../components/ui/Toast";
import {
  useDeviceType,
  useDuoBottomBarInset,
  useNativeLayoutMetrics,
  useNativeColumnLayoutMetrics,
} from "../../native/native-layout-metrics";
import { usePageKeyboardHeight } from "../keyboard/usePageKeyboardHeight";
import {
  WORKSPACE_DOCK,
  workspaceSearchBottomClearance,
} from "../layout/workspace/workspace-tabs-state";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { StoreUpdateToast } from "../app-store/StoreUpdateToast";
import { FabTopContext } from "./FabScrollContext";
import { HostPressurePill, type OpenThread } from "./HostPressurePill";
import {
  dismissThreadUndoNotice,
  readThreadUndoNotice,
  registerUndoNoticeList,
  useThreadUndoNotice,
} from "./thread-undo-notice";

const PHONE_SIDEBAR_BAR_OVERHANG = 28;

/**
 * The bottom notice slot: an undo while one is offered, then the machine load pill, then a store
 * update.
 * `onClearanceChange` reports how far above the bottom a list must end to stay clear of the
 * pill. The brief undo notice keeps what was reserved, so the list does not jump around it.
 */
export function ThreadUndoNotice(props: {
  readonly visible: boolean;
  readonly onOpenThread: OpenThread;
  readonly onClearanceChange: (clearance: number) => void;
  /** Shown in place of the load pill and undo toast while selecting threads. */
  readonly selectionBar?: ReactNode;
}) {
  const gt = useGT();
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const notice = useThreadUndoNotice();
  const insets = useSafeAreaInsets();
  const columnMetrics = useNativeColumnLayoutMetrics();
  const rootMetrics = useNativeLayoutMetrics();
  const workspace = useWorkspaceTabControls();
  const threadsTab = useWorkspaceTabsSelector((state) => state.tabs.threads);
  const deviceType = useDeviceType();
  const windowKeyboardHeight = usePageKeyboardHeight();
  const fabTop = use(FabTopContext);
  const hasSelectionBar = props.selectionBar !== undefined && props.selectionBar !== null;
  const phoneSidebar =
    Platform.OS === "ios" &&
    use(PaneContext) === "sidebar" &&
    deviceType === "phone" &&
    workspace !== null;
  // The phone's landscape sidebar reserves less than UIKit's floating tab bar covers.
  const sidebarBarOverhang = phoneSidebar ? PHONE_SIDEBAR_BAR_OVERHANG : 0;
  const keyboardHeight = phoneSidebar ? 0 : windowKeyboardHeight;
  const showsPill = notice === null && !hasSelectionBar;
  const horizontalInsets =
    Platform.OS === "ios"
      ? deviceType === "phone"
        ? { left: 29, right: 23 }
        : { left: 20, right: 20 }
      : { left: 12, right: 12 };
  const safeBottom = Math.max(insets.bottom, columnMetrics?.safeArea.bottom ?? 0);
  // The Duo's native tab pill extends above the 48-point toolbar reservation.
  const workspacePadding =
    useDuoBottomBarInset() === undefined
      ? deviceType === "phone" && keyboardHeight === 0
        ? // The compact workspace zeroes `insets.bottom` for its content; the clearance has the real one.
          Math.min(32, rootMetrics?.safeArea.bottom ?? insets.bottom)
        : 16
      : 8;
  // Replacing a notice must also cancel the native gesture tracking the old one.
  const [instance, setInstance] = useState({ notice, key: 0 });
  // Kept while the undo notice stands in for the pill; cleared once the slot is empty.
  const pillHeight = useRef<number | null>(null);
  if (instance.notice !== notice) setInstance({ notice, key: instance.key + 1 });
  const showsNotice = props.visible && !hasSelectionBar;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells screens beside the list that the module-level notice already shows here
  useEffect(() => (showsNotice ? registerUndoNoticeList() : undefined), [showsNotice]);
  if (!props.visible) return null;
  const foldedResting =
    rootMetrics?.hasHinge &&
    rootMetrics.horizontalSizeClass === "compact" &&
    // Without the rail the tabs run along the bottom, where level with them means behind them.
    rootMetrics.verticalBarEdge !== "none" &&
    threadsTab?.searchMode === "resting";
  // The workspace reserves its tab bar on top of the keyboard, but the keyboard covers that bar.
  const coveredBar = rootMetrics?.hasHinge ? 0 : keyboardHeight;
  const bottom =
    Platform.OS === "ios"
      ? foldedResting
        ? // Sit level with the rail's tab pill, which floats inside the bottom safe area.
          Math.max(
            rootMetrics.bottomBarInset ?? rootMetrics.safeArea.bottom + 8,
            keyboardHeight + 8,
          )
        : rootMetrics?.hasHinge && rootMetrics.verticalBarEdge !== "none"
          ? // The column's safe area already includes UIKit's search toolbar in this posture.
            workspaceSearchBottomClearance({
              bottomInset: rootMetrics.safeArea.bottom,
              bottomBarInset: rootMetrics.bottomBarInset,
              keyboardHeight,
            }) -
            16 +
            8
          : Math.max(
              safeBottom,
              coveredBar,
              (workspace?.bottomClearance ?? 0) - workspacePadding - coveredBar,
              sidebarBarOverhang,
            ) + 8
      : floatingTabsEnabled && keyboardHeight === 0
        ? Math.max(insets.bottom + 12, workspace?.bottomClearance ?? 0)
        : Math.max(insets.bottom, fabTop ?? 0) + 12;
  // The phone's sidebar ends above its tab dock, so the keyboard covers less of it. Barely a row of
  // results is left there, so the keyboard lifts the undo and the selection bar but hides the pill.
  const slotBottom =
    phoneSidebar && !showsPill
      ? Math.max(
          bottom,
          windowKeyboardHeight - WORKSPACE_DOCK.height - WORKSPACE_DOCK.bottomGap + 8,
        )
      : bottom;
  const pillHidden = phoneSidebar && showsPill && windowKeyboardHeight > 0;
  const reportClearance = (measuredHeight?: number) => {
    const height = measuredHeight ?? pillHeight.current;
    props.onClearanceChange(
      height === null ? 0 : (hasSelectionBar ? slotBottom : bottom) + height + 8,
    );
  };
  const reportPillHeight = (height: number) => {
    pillHeight.current = height;
    reportClearance();
  };
  const noticeCount = notice?.count ?? 1;
  const undoMessage =
    notice === null
      ? ""
      : noticeCount > 1
        ? notice.action === "Settled"
          ? gt`${plural(
              { count: noticeCount },
              {
                one: part`Settled ${{ count: noticeCount }} thread`,
                other: part`Settled ${{ count: noticeCount }} threads`,
              },
            )}`
          : notice.action === "Snoozed"
            ? gt`${plural(
                { count: noticeCount },
                {
                  one: part`Snoozed ${{ count: noticeCount }} thread`,
                  other: part`Snoozed ${{ count: noticeCount }} threads`,
                },
              )}`
            : gt`${plural(
                { count: noticeCount },
                {
                  one: part`Unpinned ${{ count: noticeCount }} thread`,
                  other: part`Unpinned ${{ count: noticeCount }} threads`,
                },
              )}`
        : notice.action === "Settled"
          ? gt`Settled thread`
          : notice.action === "Snoozed"
            ? gt`Snoozed thread`
            : notice.action === "MovedToCaptain"
              ? gt`Moved to captain`
              : notice.action === "RemovedFromCaptain"
                ? gt`Removed from captain`
                : gt`Unpinned thread`;
  return (
    <View
      key={hasSelectionBar ? "selection-bar" : instance.key}
      collapsable={false}
      className="absolute z-[100]"
      style={{ bottom: slotBottom, opacity: pillHidden ? 0 : 1, ...horizontalInsets }}
      pointerEvents={pillHidden ? "none" : "box-none"}
      // Also fires when the slot moves, such as above the keyboard, so the clearance follows it.
      onLayout={(event) => {
        const height = event.nativeEvent.layout.height;
        if (hasSelectionBar) {
          reportClearance(height > 0 ? height : undefined);
          return;
        }
        if (height === 0) pillHeight.current = null;
        reportClearance();
      }}
    >
      {hasSelectionBar ? (
        props.selectionBar
      ) : notice === null ? (
        <HostPressurePill
          onOpenThread={props.onOpenThread}
          onCollapsedHeightChange={reportPillHeight}
          fallback={<StoreUpdateToast onCollapsedHeightChange={reportPillHeight} />}
        />
      ) : (
        <Toast
          message={undoMessage}
          action={{
            label: gt`Undo`,
            onPress: () => {
              void notice.undo();
            },
          }}
          dismissMode="swipe"
          onDismiss={() => {
            // A newer action can replace the notice while the swipe is animating out.
            if (readThreadUndoNotice() === notice) dismissThreadUndoNotice();
          }}
        />
      )}
    </View>
  );
}
