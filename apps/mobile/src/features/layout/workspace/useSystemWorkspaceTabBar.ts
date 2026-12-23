import { isDuoDevice } from "../../../lib/device-type";
import { Platform } from "react-native";
import { NATIVE_LIQUID_GLASS_SUPPORTED } from "../../../native/native-glass";
import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "../adaptive-workspace-context";
import { useDeviceType, useNativeLayoutMetrics } from "../../../native/native-layout-metrics";
import { useWorkspaceTabControls, useWorkspaceTabsSelector } from "./WorkspaceTabsContext";
import { workspaceUsesColumns } from "./workspace-tabs-state";

function useWorkspacePage() {
  const settingsOpen = useWorkspaceTabControls()?.settingsOpen ?? false;
  return (
    useWorkspaceTabsSelector((state) => !workspaceUsesColumns(state.selectedTab, settingsOpen)) ===
    true
  );
}

export function useSidebarWorkspaceTabs(): "dock" | "picker" | "toolbar" | null {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const metrics = useNativeLayoutMetrics();
  const page = useWorkspacePage();
  if (Platform.OS !== "ios" || !layout.usesSplitView) return null;
  if (deviceType === "phone") return "dock";
  if (page || deviceType === "pad") return null;
  // Portrait Duo has no system rail; keep its tabs in the sidebar like iPad.
  if (deviceType === "duo-unfolded" && (metrics?.verticalBarEdge ?? "none") === "none")
    return "picker";
  return (metrics?.verticalBarEdge ?? "none") === "none" ? "toolbar" : null;
}

/** An iPhone's thread sidebar holds the workspace's tab bar, Settings among its tabs. */
export function usePhoneSidebarDock() {
  const deviceType = useDeviceType();
  const workspace = useWorkspaceTabControls();
  return Platform.OS === "ios" && deviceType === "phone" && workspace !== null;
}

/** A sideways iPhone's short tab bar, with compose beside it, close to the bottom edge. */
export function useDensePhoneDock() {
  const { layout } = useAdaptiveWorkspaceLayout();
  return usePhoneSidebarDock() && NATIVE_LIQUID_GLASS_SUPPORTED && layout.usesSplitView;
}

/** How far above the window's bottom edge content clears the tab bar in an iPhone's sidebar. */
export function usePhoneSidebarBarTop() {
  return useDensePhoneDock() ? 62 : 82;
}

/** The sidebar in view has compose beside its tabs, so the page next to it needs none. */
export function useSidebarHasCompose() {
  const picker = useSidebarWorkspaceTabs() === "picker";
  const dense = useDensePhoneDock();
  const { panes } = useWorkspacePaneState();
  return picker || (dense && panes.primarySidebarVisible);
}

export function useCompactWorkspaceTabs() {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  // The compact glass picker reserves the trailing edge for a separate compose button.
  return (
    Platform.OS === "ios" &&
    deviceType !== "pad" &&
    !layout.usesSplitView &&
    !isDuoDevice(deviceType)
  );
}

/** The workspace tab bar floats with compose beside it. Before iOS 26 UITabBar is opaque and
 * full width, so it sits flush and compose stays in the header. */
export function useFloatingWorkspaceTabs() {
  const { layout } = useAdaptiveWorkspaceLayout();
  const deviceType = useDeviceType();
  const compactTabs = useCompactWorkspaceTabs();
  return (
    NATIVE_LIQUID_GLASS_SUPPORTED &&
    (compactTabs || (deviceType === "pad" && !layout.usesSplitView))
  );
}

export function useSystemWorkspaceTabBar() {
  const deviceType = useDeviceType();
  const { layout } = useAdaptiveWorkspaceLayout();
  const sidebarTabs = useSidebarWorkspaceTabs();
  const compactTabs = useCompactWorkspaceTabs();
  return (
    Platform.OS === "ios" &&
    deviceType !== "pad" &&
    layout.variant !== "medium" &&
    sidebarTabs === null &&
    !compactTabs
  );
}
