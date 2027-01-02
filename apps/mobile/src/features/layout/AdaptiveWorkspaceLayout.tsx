import { useGT } from "gt-react-native";
import { AndroidHomeFabLayout } from "../home/AndroidHomeFab";
import {
  WorkspaceColumnsRendererContext,
  WorkspacePresentationHostContext,
  WorkspaceVisibleRouteContext,
} from "./workspace-presentation-context";
import { useAndroidFloatingTabs } from "../settings/appearance/AppearancePreferencesProvider";
import {
  SafeAreaInsetsContext,
  SafeAreaView,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { KeyboardController } from "react-native-keyboard-controller";
import {
  AdaptiveWorkspaceContext,
  WorkspacePaneStateContext,
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
  type AdaptiveWorkspaceActions,
} from "./adaptive-workspace-context";
import { threadSelectionDeferral } from "./deferred-navigation";
import { uuidv4 } from "../../lib/uuid";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { SidebarProjectGroupingMode } from "@t3tools/contracts/settings";
import { useAtomValue } from "@effect/atom-react";
import {
  CommonActions,
  NavigationContext,
  NavigationRouteContext,
  useNavigation,
} from "@react-navigation/native";
import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import {
  constrainAuxiliaryPaneWidth,
  deriveFileInspectorPaneLayout,
  alignListPaneToHinge,
  deriveLayout,
  EXPANDED_LAYOUT_MIN_WIDTH,
  SPLIT_LAYOUT_MIN_HEIGHT,
  workspaceListPaneWidth,
  type VerticalHinge,
  deriveWorkspacePaneLayout,
  isPrimarySidebarPinned,
  isWorkspaceListPath,
  nativeInspectorColumnWidth,
} from "../../lib/layout";
import type { ThreadListFilters } from "../../persistence/mobile-preferences";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects } from "../../state/entities";
import { readNewThreadProject } from "../../state/new-thread-project";
import { environmentThreadShells } from "../../state/threads";
import { withKnownPullRequestSummary } from "../../state/use-thread-pr";
import { mobilePreferencesAtom } from "../../state/preferences";
import { workspaceConnections } from "../../state/workspace";
import {
  DEFAULT_MOBILE_PROJECT_GROUPING_SETTINGS,
  resolveMobileProjectGroupingSettings,
} from "../../state/project-grouping";
import {
  parseActiveThreadPath,
  useHardwareKeyboardCommand,
} from "../keyboard/hardwareKeyboardCommands";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { useEnabledNavigationTabs } from "./workspace/navigation-tabs";
import { floatingTabsMetrics } from "./workspace/floating-workspace-tabs";
import {
  AndroidWorkspaceNavigation,
  FloatingWorkspaceTabs,
  ANDROID_WORKSPACE_RAIL_WIDTH,
} from "./workspace/AndroidWorkspaceNavigation";
import {
  selectWorkspaceDetail,
  type WorkspaceDetail,
  type WorkspaceDetailSheet,
} from "./workspace/workspace-detail-selection";
import { startOpeningDetail } from "./workspace/useSelectWorkspaceDetail";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "./workspace/WorkspaceTabsContext";
import { HomeListOptionsProvider } from "../home/home-list-options";
import { buildHomeProjectScopes, resolveHomeProjectFilterScope } from "../home/homeThreadList";
import {
  newTaskDestination,
  newTaskFilteredProject,
  newTaskListEnvironmentId,
} from "../threads/new-task-project-selection";
import { RenderErrorBoundary, RenderFailureView } from "../../components/RenderErrorBoundary";
import { PaneContext } from "../../components/ui/Pane";
import { WORKSPACE_PANE_TIMING } from "./workspace-pane-animation";
import { WorkspaceInspectorPane } from "./workspace-inspector-pane";
import { WorkspaceInspectorSheet } from "./workspace-inspector-sheet";
import { ThreadListPanel, useThreadListPanel } from "./thread-list-panel";
import { WorkspacePanelSwipe } from "./workspace-panel-swipe";
import type { InspectorContent } from "./inspector-panes";
import {
  WorkspaceContentWidthContext,
  WorkspaceSettledContentWidthContext,
} from "./workspace-content-width";
import {
  NativeWorkspaceModeContext,
  NativeWorkspaceInspectorContext,
} from "../../native/v5-workspace-context";

import { useDeviceType, useNativeLayoutMetrics } from "../../native/native-layout-metrics";
import { AndroidHingeObserver } from "../../native/AndroidHingeObserver";
import { WindowHingeContext } from "../../native/window-hinge-context";
import { useAndroidWorkspaceRoot } from "./workspace/AndroidWorkspaceTabsProvider";
import { dispatchRootStackReset, rootStackState } from "../../lib/root-stack-reset";
import {
  currentWorkspaceSelections,
  markWorkspaceThreadReopened,
  workspaceSelectionCheck,
} from "./workspace/workspace-selection-store";
import {
  threadReopenedByTab,
  workspaceTabColumns,
  workspaceTabNavigationState,
} from "./workspace/workspace-tab-navigation";
import {
  workspaceTabOf,
  workspaceUsesColumns,
  type WorkspaceTab,
} from "./workspace/workspace-tabs-state";
import { WorkspaceTabDock } from "./workspace/WorkspaceTabDock";
import { workspaceRoutesOf, workspaceTabRoutesOf } from "./workspace-overlay-routes";
import { SettingsWorkspaceLayout } from "../settings/SettingsWorkspaceLayout";
import { WorkspaceThreadSidebar } from "./workspace/WorkspaceThreadSidebar";

export { useAdaptiveWorkspaceLayout, useWorkspacePaneState };

/**
 * The page directly above `routeKey`, on top of the stack, that was opened from its panel
 * (`fromPanel`): the panel stays as it was beside that page, as beside its own route.
 */
export function panelPageAbove(
  state:
    | {
        readonly index: number;
        readonly routes: ReadonlyArray<{ readonly key: string; readonly params?: object }>;
      }
    | undefined,
  routeKey: string,
): string | undefined {
  const top = state?.routes[state.index];
  if (state === undefined || top === undefined || state.routes[state.index - 1]?.key !== routeKey)
    return undefined;
  return (top.params as { readonly fromPanel?: unknown } | undefined)?.fromPanel === true
    ? top.key
    : undefined;
}

/**
 * Shows these panes in the workspace's inspector while this screen is focused. Register on focus
 * events because frozen blurred screens may never clean up.
 */
export function Inspector(props: {
  readonly content: InspectorContent;
  /** Opens the column the first time this key registers while its route stays on the stack. */
  readonly revealKey?: string;
}) {
  const { registerWorkspaceInspector } = useAdaptiveWorkspaceLayout();
  const navigation = use(NavigationContext);
  const route = use(NavigationRouteContext);
  const visibleWorkspaceRoute = use(WorkspaceVisibleRouteContext);
  const content: InspectorContent = {
    ...props.content,
    owner: route?.key,
    resetKeys: [route?.key, ...(props.content.resetKeys ?? [])],
    panes: props.content.panes.map((pane) => ({
      ...pane,
      render: () => (
        <NavigationContext.Provider value={navigation}>
          <NavigationRouteContext.Provider value={route}>
            {pane.render()}
          </NavigationRouteContext.Provider>
        </NavigationContext.Provider>
      ),
    })),
  };
  const focusedRef = useRef(false);
  const deactivateRef = useRef<(() => void) | null>(null);
  // The page opened from this panel that it stays beside, kept while something covers that page.
  const heldByRef = useRef<string | null>(null);
  const registeredKeyRef = useRef<string | undefined>(undefined);

  const syncRegistration = useEffectEvent(() => {
    if (!focusedRef.current) {
      deactivateRef.current?.();
      return;
    }
    const heldBy = heldByRef.current;
    const key = heldBy ?? route?.key;
    const previousKey = registeredKeyRef.current;
    registeredKeyRef.current = key;
    deactivateRef.current = registerWorkspaceInspector(
      content,
      key,
      heldBy === null ? props.revealKey : undefined,
      previousKey === key ? undefined : previousKey,
    );
  });
  const holdForPageAbove = (): boolean => {
    const above =
      route === undefined ? undefined : panelPageAbove(navigation?.getState(), route.key);
    if (above === undefined) return false;
    if (heldByRef.current !== above || !focusedRef.current) {
      heldByRef.current = above;
      focusedRef.current = true;
      syncRegistration();
    }
    return true;
  };
  // An overlay (a maximized thread, a sheet) blurs the route but leaves it the visible workspace
  // page, so the column stays registered and the sidebar doesn't shift behind the overlay.
  const isUnderSheet = () => {
    if (route === undefined || navigation === undefined) return false;
    const isShown = (key: string | undefined) =>
      key !== undefined && (key === route.key || key === heldByRef.current);
    if (visibleWorkspaceRoute !== null) return isShown(visibleWorkspaceRoute);
    if (Platform.OS !== "ios") return false;
    const state = rootStackState(navigation);
    const shown = state?.routes.slice(0, state.index + 1) ?? [];
    return isShown(workspaceTabRoutesOf(shown).workspace.at(-1)?.key);
  };
  const handleCovered = useEffectEvent(() => {
    if (navigation?.isFocused()) return;
    if (!focusedRef.current && heldByRef.current === null) return;
    // The page opened from the panel is back on top without this route regaining focus.
    if (holdForPageAbove()) return;
    if (!focusedRef.current || isUnderSheet()) return;
    focusedRef.current = false;
    syncRegistration();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Navigation focus events own the inspector registration lifetime.
  useEffect(() => {
    if (navigation === undefined) return;
    const focus = () => {
      if (focusedRef.current && heldByRef.current === null) return;
      heldByRef.current = null;
      focusedRef.current = true;
      syncRegistration();
    };
    if (navigation.isFocused()) focus();
    const unsubscribeFocus = navigation.addListener("focus", focus);
    const unsubscribeBlur = navigation.addListener("blur", handleCovered);
    // A page that replaces the sheet, or one opened from the panel, doesn't blur this route again.
    const unsubscribeState = navigation.addListener("state", handleCovered);
    return () => {
      unsubscribeFocus();
      unsubscribeBlur();
      unsubscribeState();
      heldByRef.current = null;
      registeredKeyRef.current = undefined;
      focusedRef.current = false;
      deactivateRef.current?.();
      deactivateRef.current = null;
    };
  }, [navigation]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Changed column content replaces the focused inspector registration.
  useEffect(() => {
    if (focusedRef.current) {
      syncRegistration();
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Changed column content replaces its existing native workspace registration.
  }, [props.content, props.revealKey]);
  return null;
}

/**
 * Actions whose identities never change, so a pane toggle doesn't re-render every screen that
 * holds one. Each call runs the latest render's handler.
 */
function useStableActions(actions: Required<AdaptiveWorkspaceActions>): AdaptiveWorkspaceActions {
  const latest = useRef(actions);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- points the stable actions at the handlers this commit rendered
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const [stable] = useState((): AdaptiveWorkspaceActions => ({
    startNewTask: () => latest.current.startNewTask(),
    selectDetail: (detail, sheet) => latest.current.selectDetail(detail, sheet),
    registerWorkspaceInspector: (content, routeKey, revealKey, previousKey) =>
      latest.current.registerWorkspaceInspector(content, routeKey, revealKey, previousKey),
    setPrimarySidebarSearchQuery: (query) => latest.current.setPrimarySidebarSearchQuery(query),
    showInspector: () => latest.current.showInspector(),
    closeInspectorSheet: () => latest.current.closeInspectorSheet(),
    toggleAuxiliaryPane: () => latest.current.toggleAuxiliaryPane(),
    togglePrimarySidebar: () => latest.current.togglePrimarySidebar(),
    revealPrimarySidebar: () => latest.current.revealPrimarySidebar(),
    setPrimarySidebarVisible: (visible) => latest.current.setPrimarySidebarVisible(visible),
    closeThreadList: () => latest.current.closeThreadList(),
    openWorkspaceTab: (tab, options) => latest.current.openWorkspaceTab(tab, options),
    setAuxiliaryPaneWidth: (width) => latest.current.setAuxiliaryPaneWidth(width),
    setNativeInspectorWidth: (width) => latest.current.setNativeInspectorWidth(width),
  }));
  return stable;
}

export function AdaptiveWorkspaceLayout(props: {
  readonly children: ReactNode;
  readonly pathname: string;
  readonly workspaceRouteKey: string | undefined;
  readonly workspaceRouteName: string | undefined;
}) {
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  if (!AsyncResult.isSuccess(preferencesResult)) {
    return AsyncResult.isFailure(preferencesResult) ? (
      <AdaptiveWorkspaceLayoutContent
        {...props}
        projectGroupingMode={DEFAULT_MOBILE_PROJECT_GROUPING_SETTINGS.sidebarProjectGroupingMode}
      />
    ) : null;
  }
  const groupingSettings = resolveMobileProjectGroupingSettings(preferencesResult.value);
  return (
    <AdaptiveWorkspaceLayoutContent
      {...props}
      projectGroupingMode={groupingSettings.sidebarProjectGroupingMode}
      savedThreadListFilters={preferencesResult.value.threadListFilters}
    />
  );
}

function AdaptiveWorkspaceLayoutContent(
  props: {
    readonly children: ReactNode;
    readonly pathname: string;
    readonly workspaceRouteKey: string | undefined;
    readonly workspaceRouteName: string | undefined;
  } & {
    readonly projectGroupingMode: SidebarProjectGroupingMode;
    readonly savedThreadListFilters?: ThreadListFilters | undefined;
  },
) {
  const gt = useGT();
  const floatingTabsEnabled = useAndroidFloatingTabs();
  const projectGroupingMode = props.projectGroupingMode;
  const nativeWorkspace = use(NativeWorkspaceModeContext);
  const usesPresentationHost = use(WorkspacePresentationHostContext);
  const windowDimensions = useWindowDimensions();
  const safeAreaFrame = useSafeAreaFrame();
  const nativeMetrics = useNativeLayoutMetrics();
  const deviceType = useDeviceType();
  const iosPhone = Platform.OS === "ios" && deviceType === "phone";
  // Android reports the window rotation before the safe-area frame. Use the root
  // frame for the actual pane width once it matches the new orientation.
  const windowLandscape = windowDimensions.width > windowDimensions.height;
  const frameLandscape = safeAreaFrame.width > safeAreaFrame.height;
  const { width: windowWidth, height } =
    Platform.OS === "android" && windowLandscape === frameLandscape
      ? safeAreaFrame
      : (nativeMetrics ?? windowDimensions);
  const pathname = props.pathname;
  const workspace = useWorkspaceTabControls();
  const selectedTabUsesColumns = useWorkspaceTabsSelector((state) =>
    workspaceUsesColumns(state.selectedTab),
  );
  const phoneSidebarDock = iosPhone && workspace !== null;
  // Settings and Usage occupy the workspace rather than a list/detail pair.
  const androidSettingsOpen = useAndroidWorkspaceRoot()?.settingsOpen ?? false;
  const safeAreaInsets = useSafeAreaInsets();
  const isPad = Platform.OS === "ios" && Platform.isPad;
  const insetLandscapeEdges = !nativeWorkspace && !isPad && windowWidth > height;
  const edgeInsets = iosPhone ? (nativeMetrics?.safeArea ?? safeAreaInsets) : safeAreaInsets;
  const leftInset = insetLandscapeEdges ? edgeInsets.left : 0;
  const rightInset = insetLandscapeEdges ? edgeInsets.right : 0;
  const viewportWidth = windowWidth - leftInset - rightInset;
  // The row that holds the columns is already clear of these sides, so nothing in it insets again.
  const columnsInset = !iosPhone && (leftInset > 0 || rightInset > 0);
  const columnInsets = useMemo(
    () => (columnsInset ? { ...safeAreaInsets, left: 0, right: 0 } : safeAreaInsets),
    [columnsInset, safeAreaInsets],
  );
  // Android has no native metrics, so decide on the width its inset column row actually gets.
  const layoutWidth = Platform.OS === "android" ? viewportWidth : windowWidth;
  const workspacePage =
    Platform.OS === "android" && (androidSettingsOpen || selectedTabUsesColumns === false);
  const navigation = useNavigation();
  const [primarySidebarPreferredVisible, setPrimarySidebarPreferredVisible] = useState(true);
  const [fileInspectorPreferredVisible, setFileInspectorPreferredVisible] = useState(true);
  const [nativeInspectorWidthFraction, setNativeInspectorWidthFraction] = useState(0.4);
  const horizontalSafeArea =
    (nativeMetrics?.safeArea.left ?? 0) + (nativeMetrics?.safeArea.right ?? 0);
  const inspectorWidthFor = (fraction: number) =>
    nativeInspectorColumnWidth({ viewportWidth, horizontalSafeArea, fraction });
  const nativeInspectorWidth = inspectorWidthFor(nativeInspectorWidthFraction);
  const [fileInspectorPreferredWidth, setFileInspectorPreferredWidth] = useState<number | null>(
    null,
  );
  const [primarySidebarSearchQuery, setPrimarySidebarSearchQuery] = useState("");
  const [railOverlay, setRailOverlay] = useState(false);
  // The compiler can't memoize these derivations: they stay live across later hook calls. Fresh
  // objects here change the workspace context on every render, so every workspace screen
  // re-renders on any layout state change, and the inspector registration then loops: each
  // re-register re-renders its screen, which hands over a new inspector renderer.
  const baseLayout = useMemo(
    () => deriveLayout({ width: layoutWidth, height, nativeMetrics, nativeWorkspace, isPad }),
    [height, layoutWidth, nativeMetrics, nativeWorkspace, isPad],
  );
  // The overlay sidebar closes when a page opens from it, and stays open on a list or on the
  // page a tab switch opened (`keepOpenFor`, set by that switch). UIKit opens or resizes the
  // native split with the overlay closed.
  const [overlaySidebar, setOverlaySidebar] = useState({
    active: baseLayout.variant === "medium",
    pathname,
    visible: !nativeWorkspace && isWorkspaceListPath(pathname),
    keepOpenFor: null as string | null,
  });
  const overlayFlipped = overlaySidebar.active !== (baseLayout.variant === "medium");
  if (overlayFlipped || (overlaySidebar.active && overlaySidebar.pathname !== pathname)) {
    setOverlaySidebar({
      active: baseLayout.variant === "medium",
      pathname,
      visible:
        !(nativeWorkspace && overlayFlipped) &&
        (isWorkspaceListPath(pathname) ||
          (overlaySidebar.keepOpenFor !== null &&
            overlaySidebar.keepOpenFor === props.workspaceRouteKey)),
      keepOpenFor: null,
    });
  }
  const preferredSidebarVisible =
    baseLayout.variant === "medium" ? overlaySidebar.visible : primarySidebarPreferredVisible;
  const primarySidebarPinned = isPrimarySidebarPinned({
    pathname,
    nativeWorkspace,
    usesSplitView: baseLayout.usesSplitView,
  });
  const showPrimarySidebar = !workspacePage && (primarySidebarPinned || preferredSidebarVisible);
  // Medium windows float the sidebar over a page; beside a list it keeps its room.
  const sidebarFloats =
    baseLayout.variant === "medium" &&
    (nativeWorkspace || (!primarySidebarPinned && !workspacePage));
  const shouldRenderNavigationRail =
    Platform.OS === "android" && baseLayout.usesSplitView && !floatingTabsEnabled;
  const enabledTabs = useEnabledNavigationTabs();
  const { scale, fabSize } = useAndroidControlSizing();
  const floatingTabs = floatingTabsMetrics(enabledTabs.length + 1, scale, fabSize);
  // The rail stays whether or not the sidebar shows; only the list pane comes and goes.
  const navigationRailWidth = shouldRenderNavigationRail ? ANDROID_WORKSPACE_RAIL_WIDTH : 0;
  const [hinge, setHinge] = useState<VerticalHinge | null>(null);
  const [windowHinge, setWindowHinge] = useState<VerticalHinge | null>(null);
  const handleHingeChange = (next: VerticalHinge | null, nextWindow: VerticalHinge | null) => {
    setHinge(next);
    setWindowHinge(nextWindow);
  };
  const layout = useMemo(() => {
    const aligned = alignListPaneToHinge({
      layout: baseLayout,
      hinge,
      viewportWidth,
      leadingWidth: navigationRailWidth,
    });
    if (
      !floatingTabsEnabled ||
      !aligned.usesSplitView ||
      aligned.listPaneGap !== undefined ||
      aligned.listPaneWidth === null ||
      aligned.listPaneWidth >= floatingTabs.row ||
      viewportWidth - floatingTabs.row < 320
    )
      return aligned;
    return { ...aligned, listPaneWidth: floatingTabs.row };
  }, [
    baseLayout,
    hinge,
    navigationRailWidth,
    viewportWidth,
    floatingTabs.row,
    floatingTabsEnabled,
  ]);
  // iPhone columns wrap inside the safe area at any width; Android's only beside a split, since
  // outside one its page fills the row.
  const phoneInspectorColumn =
    iosPhone ||
    (Platform.OS === "android" &&
      Math.min(windowWidth, height) < SPLIT_LAYOUT_MIN_HEIGHT &&
      layout.usesSplitView);
  // The rail keeps its room even while the sidebar floats; only the list pane overlays the page.
  const width = viewportWidth - navigationRailWidth;
  // The sidebar stays mounted under a workspace page, so its list is ready on the way back.
  const shouldRenderPrimarySidebar = layout.usesSplitView;
  const fileInspector = useMemo(
    () =>
      deriveFileInspectorPaneLayout({
        layout,
        viewportWidth: width,
        preferredWidth: fileInspectorPreferredWidth ?? undefined,
        phoneColumn: phoneInspectorColumn,
      }),
    [fileInspectorPreferredWidth, layout, phoneInspectorColumn, width],
  );
  const setInspectorWidth = (preferredWidth: number) =>
    setFileInspectorPreferredWidth(
      constrainAuxiliaryPaneWidth({ preferredWidth, viewportWidth: width }),
    );
  const [workspaceInspector, setWorkspaceInspector] = useState<{
    readonly content: InspectorContent;
    readonly active: boolean;
    readonly routeKey: string | undefined;
  } | null>(null);
  // Without a column the inspector is a sheet, opened only on request for the route on top, and
  // shown again when that route returns to the top.
  const [inspectorSheetRoute, setInspectorSheetRoute] = useState<string | null>(null);
  const inspectorSheetOpen =
    !fileInspector.supported &&
    !workspacePage &&
    inspectorSheetRoute !== null &&
    workspaceInspector?.active === true &&
    workspaceInspector.routeKey === inspectorSheetRoute;
  const inspectorActive = workspaceInspector?.active ?? false;
  const panes = useMemo(
    () =>
      deriveWorkspacePaneLayout({
        layout,
        viewportWidth: width,
        horizontalSafeArea,
        nativeWorkspace,
        primarySidebarFloats: sidebarFloats,
        primarySidebarPreferredVisible: showPrimarySidebar,
        // Only a column a screen fills makes room, so a stale preference can't hide the sidebar.
        auxiliaryPanePreferredVisible:
          !workspacePage && inspectorActive && fileInspectorPreferredVisible,
        auxiliaryPanePreferredWidth: fileInspectorPreferredWidth ?? undefined,
        nativeInspectorWidth,
        phoneInspectorColumn,
      }),
    [
      nativeInspectorWidth,
      phoneInspectorColumn,
      horizontalSafeArea,
      fileInspectorPreferredVisible,
      fileInspectorPreferredWidth,
      inspectorActive,
      layout,
      nativeWorkspace,
      showPrimarySidebar,
      sidebarFloats,
      width,
      workspacePage,
    ],
  );
  // Routes still on the stack remember their reveal, so going back to one keeps the user's choice.
  const revealedInspectors = useRef<ReadonlyMap<string, string>>(new Map());
  const workspaceInspectorOwner = useRef<symbol | null>(null);
  const registerWorkspaceInspector = (
    content: InspectorContent,
    routeKey: string | undefined,
    revealKey?: string,
    /** The route it was shown for until now: a panel open beside that one stays open beside this. */
    previousKey?: string,
  ) => {
    const owner = Symbol("workspace-inspector");
    workspaceInspectorOwner.current = owner;
    setWorkspaceInspector({ content, active: true, routeKey });
    if (previousKey !== undefined) {
      setInspectorSheetRoute((current) => (current === previousKey ? (routeKey ?? null) : current));
    }
    if (
      routeKey !== undefined &&
      revealKey !== undefined &&
      revealedInspectors.current.get(routeKey) !== revealKey
    ) {
      const state = rootStackState(navigation);
      const live = new Set(state?.routes.slice(0, state.index + 1).map((route) => route.key));
      revealedInspectors.current = new Map(
        [...revealedInspectors.current, [routeKey, revealKey] as const].filter(
          ([key]) => live.has(key) || key === routeKey,
        ),
      );
      setFileInspectorPreferredVisible(true);
    }

    return () => {
      // Outgoing screens deactivate after incoming registration; only the current owner may deactivate.
      if (workspaceInspectorOwner.current !== owner) {
        return;
      }
      setWorkspaceInspector((current) => (current === null ? null : { ...current, active: false }));
    };
  };
  const handleWorkspaceInspectorClosed = () => {
    setWorkspaceInspector((current) => (current !== null && !current.active ? null : current));
  };
  const setPrimarySidebarVisible = (visible: boolean) => {
    if (layout.variant === "medium") {
      setOverlaySidebar((current) => ({ ...current, visible }));
    } else {
      setPrimarySidebarPreferredVisible(visible);
    }
  };
  // Resizing into a column closes the sheet without this, so the inspector moves into the column.
  const dismissInspectorSheet = () => {
    setFileInspectorPreferredVisible(false);
    setInspectorSheetRoute(null);
  };
  // The window alone decides, as `SidePanel` does: a short phone held sideways can stay compact.
  const threadListSlides =
    !nativeWorkspace &&
    (iosPhone || Platform.OS === "android") &&
    !layout.usesSplitView &&
    !windowLandscape;
  const threadList = useThreadListPanel({
    slides: threadListSlides,
    available: threadListSlides && pathname !== "/" && !pathname.startsWith("/settings"),
    pathname,
    onOpen: () => {
      void KeyboardController.dismiss();
      setInspectorSheetRoute(null);
      // Android's sidebar lists the selected tab, which a link to a chat leaves as it was.
      if (Platform.OS === "android") workspace?.dispatch({ type: "select", tab: "threads" });
    },
  });
  const togglePrimarySidebar = () => {
    if (primarySidebarPinned) {
      return;
    }
    if (threadList.available) {
      if (!threadList.close()) threadList.open();
      return;
    }
    if (!panes.primarySidebarVisible && panes.primarySidebarSuppressedByAuxiliary) {
      dismissInspectorSheet();
      setPrimarySidebarPreferredVisible(true);
      return;
    }
    setPrimarySidebarVisible(!preferredSidebarVisible);
  };
  const revealPrimarySidebar = () => {
    if (threadList.available) {
      threadList.open();
      return;
    }
    if (panes.primarySidebarSuppressedByAuxiliary) {
      dismissInspectorSheet();
    }
    setPrimarySidebarVisible(true);
  };
  const handleToggleSidebarCommand = () => {
    togglePrimarySidebar();
    return true;
  };
  const sidebarCommands = primarySidebarPinned ? [] : (["toggleSidebar"] as const);
  useHardwareKeyboardCommand(sidebarCommands, handleToggleSidebarCommand);
  const showInspector = () => {
    threadList.close();
    setFileInspectorPreferredVisible(true);
    if (fileInspector.supported) {
      setInspectorSheetRoute(null);
      return;
    }
    const state = rootStackState(navigation);
    const top = workspaceRoutesOf(state?.routes.slice(0, state.index + 1) ?? []).workspace.at(-1);
    setInspectorSheetRoute(top?.key ?? null);
  };
  const handleOpenFilesCommand = () => {
    const activeThread = parseActiveThreadPath(pathname);
    if (!layout.usesSplitView || !fileInspector.supported || activeThread === null) {
      return false;
    }
    showInspector();
    if (props.workspaceRouteName === "ThreadFiles" || props.workspaceRouteName === "ThreadFile") {
      return true;
    }
    navigation.navigate("ThreadFiles", activeThread);
    return true;
  };
  useHardwareKeyboardCommand("files", handleOpenFilesCommand);
  const toggleAuxiliaryPane = () => {
    if (fileInspector.supported) {
      setFileInspectorPreferredVisible((current) => !current);
      setInspectorSheetRoute(null);
    } else if (inspectorSheetOpen) dismissInspectorSheet();
    else showInspector();
  };
  /**
   * The one way to open a workspace tab: replaces the workspace with the tab's list and, when the
   * window has columns, the page it last showed, keeping any sheet on top. An overlay sidebar
   * stays open over that page.
   */
  const openWorkspaceTab = (
    tab: WorkspaceTab | "settings",
    options?: { readonly columns?: boolean; readonly keepPages?: boolean },
  ) => {
    const state = rootStackState(navigation);
    if (!state) return;
    const { workspace, overlays } = workspaceTabRoutesOf(
      state.routes.slice(0, state.index + 1),
      options?.keepPages,
    );
    const next = workspaceTabNavigationState(
      { ...state, routes: workspace },
      tab,
      currentWorkspaceSelections(),
      {
        columns: workspaceTabColumns(Platform.OS, tab, options?.columns ?? layout.usesSplitView),
        check: workspaceSelectionCheck,
        overlays,
        seedPullRequest: withKnownPullRequestSummary,
      },
    );
    if (tab === "threads") {
      const reopened = threadReopenedByTab(workspace, next.routes, currentWorkspaceSelections());
      if (reopened !== "unchanged") markWorkspaceThreadReopened(reopened);
    }
    if (layout.variant === "medium") {
      const opened = next.routes.at(-1 - overlays.length)?.key ?? null;
      setOverlaySidebar((current) => ({ ...current, visible: true, keepOpenFor: opened }));
    }
    dispatchRootStackReset(navigation, state, next);
  };
  const handleOpenSettings = () => openWorkspaceTab("settings");

  /** The one way to show a page in the detail column; see `selectWorkspaceDetail`. */
  function handleSelectDetail(detail: WorkspaceDetail, sheet?: WorkspaceDetailSheet) {
    threadSelectionDeferral.run(() => {
      if (Platform.OS === "android") Keyboard.dismiss();
      threadList.close();
      setFileInspectorPreferredVisible(false);
      setInspectorSheetRoute(null);
      if (layout.variant === "medium") setPrimarySidebarVisible(false);
      // On iOS a page opened from another tab's list keeps that list, for Back and beside it.
      if (Platform.OS === "android") {
        workspace?.dispatch({ type: "select", tab: workspaceTabOf(detail.name) });
      }
      // A chat the user selects is theirs, also when the app had reopened that same chat.
      if (detail.name === "Thread") markWorkspaceThreadReopened(undefined);
      startOpeningDetail(detail);
      navigation.dispatch(selectWorkspaceDetail(detail, sheet));
    });
  }
  const handleSelectThreadRoute = (params: ReactNavigation.RootParamList["Thread"]) =>
    handleSelectDetail({ name: "Thread", params });

  const projects = useProjects();
  const compactAndroidSettings =
    Platform.OS === "android" && androidSettingsOpen && !layout.usesSplitView;
  // Memoized for the same reason as the derivations above: screens read these insets.
  const contentInsets = useMemo(
    () =>
      compactAndroidSettings && !floatingTabsEnabled
        ? { ...columnInsets, bottom: 0 }
        : columnInsets,
    [compactAndroidSettings, floatingTabsEnabled, columnInsets],
  );
  // Reads the open page when pressed, so the layout context doesn't change on every navigation.
  const handleStartNewTask = () => {
    const state = rootStackState(navigation);
    const currentRoute = workspaceRoutesOf(
      state?.routes.slice(0, state.index + 1) ?? [],
    ).workspace.at(-1);
    const params =
      currentRoute?.name === "Thread"
        ? (currentRoute.params as ReactNavigation.RootParamList["Thread"])
        : undefined;
    const first = (value: string | string[] | undefined) =>
      Array.isArray(value) ? value[0] : value;
    const environmentId = first(params?.environmentId);
    const threadId = first(params?.threadId);
    // The full index, not the sidebar list: subagent and archived threads are current threads too.
    const projectId =
      environmentId && threadId
        ? appAtomRegistry
            .get(
              environmentThreadShells.environmentThreadIndexAtom(EnvironmentId.make(environmentId)),
            )
            .get(ThreadId.make(threadId))?.projectId
        : undefined;
    const preferences = appAtomRegistry.get(mobilePreferencesAtom);
    const saved = AsyncResult.isSuccess(preferences) ? preferences.value : undefined;
    const listFilters = saved?.threadListFilters;
    const environments = appAtomRegistry.get(workspaceConnections.environmentsAtom);
    const listEnvironmentId = newTaskListEnvironmentId(listFilters?.environmentId, environments);
    const filteredScope = resolveHomeProjectFilterScope(
      buildHomeProjectScopes({ projects, environmentId: listEnvironmentId, projectGroupingMode }),
      projects,
      { selectedProjectKey: listFilters?.projectKey ?? null, projectGroupingMode },
    );
    const connectedEnvironmentIds = new Set(
      environments
        .filter((environment) => environment.connectionState === "connected")
        .map((environment) => environment.environmentId),
    );
    const destination = newTaskDestination({
      projects,
      requestId: uuidv4(),
      useLastProject: saved?.useLastProjectForNewThreads,
      currentProject: environmentId && projectId ? { environmentId, projectId } : undefined,
      filteredProject: filteredScope
        ? newTaskFilteredProject(
            filteredScope,
            listEnvironmentId,
            connectedEnvironmentIds,
            saved?.lastThreadProject,
          )
        : undefined,
      lastProject: saved?.lastThreadProject,
      onReadyMachine: readNewThreadProject,
    });
    // Without a project the draft would only push the picker over itself a frame later; open it directly.
    if (destination.draft.projectId === undefined) {
      threadList.close();
      navigation.dispatch(CommonActions.navigate("NewTaskProject"));
      return;
    }
    handleSelectThreadRoute(destination);
  };

  useHardwareKeyboardCommand("newTask", () => {
    handleStartNewTask();
    return true;
  });

  const inspectorColumnTargetWidth = panes.auxiliaryPaneVisible
    ? (panes.auxiliaryPaneWidth ?? 0)
    : 0;
  // Android's split content is a rounded card: keep it off the screen edge like the list card.
  const contentEndGap = Platform.OS === "android" && layout.usesSplitView ? 4 : 0;
  const wrapAndroidColumns =
    Platform.OS === "android" &&
    Math.min(windowWidth, height) < SPLIT_LAYOUT_MIN_HEIGHT &&
    !hinge &&
    !workspacePage &&
    !panes.auxiliaryPaneVisible;
  // Lay out detail first. Below 720 usable points the full-height sidebar wraps
  // outside the clipped row in the same native resize, before JS gets the new size.
  const wrapColumns = iosPhone || wrapAndroidColumns;
  // On larger Android windows the split is one strip: a sidebar slot of fixed width, then the detail pane. The
  // sidebar never resizes; both slide by one offset, so together they always fill the width.
  const stripSidebar =
    !wrapAndroidColumns &&
    Platform.OS === "android" &&
    layout.usesSplitView &&
    layout.listPaneWidth !== null &&
    !workspacePage &&
    !sidebarFloats;
  const sidebarSlotWidth = (layout.listPaneWidth ?? 0) + (layout.listPaneGap ?? 0);
  const phoneSidebarWidth =
    layout.listPaneWidth ?? workspaceListPaneWidth(Math.max(windowWidth, height));
  const wrappedSidebarWidth =
    panes.primarySidebarWhenExpanded && !panes.primarySidebarSuppressedByAuxiliary
      ? phoneSidebarWidth
      : 0;
  const wrappedDetailWidth =
    EXPANDED_LAYOUT_MIN_WIDTH - phoneSidebarWidth - navigationRailWidth - contentEndGap;
  // The pane takes its new width in the commit that starts the sidebar moving, so it rewraps as
  // the strip starts to slide rather than after it lands.
  const contentSpansSidebar = stripSidebar && !panes.primarySidebarVisible;
  const contentTargetWidth = !layout.usesSplitView
    ? null
    : Math.max(
        0,
        (contentSpansSidebar ? width : panes.contentPaneWidth) -
          inspectorColumnTargetWidth -
          contentEndGap,
      );
  // A workspace page (Usage) lays out at this width even while hidden behind another tab, so
  // opening it widens nothing it measured.
  const workspacePageWidth = !layout.usesSplitView
    ? null
    : workspacePage
      ? contentTargetWidth
      : Math.max(
          0,
          viewportWidth -
            (shouldRenderNavigationRail ? ANDROID_WORKSPACE_RAIL_WIDTH : 0) -
            contentEndGap,
        );
  const [listPaneSizing, setListPaneSizing] = useState({
    viewportWidth,
    workspacePage,
    sidebarVisible: panes.primarySidebarVisible,
    listPaneTarget: layout.listPaneWidth,
    listPaneFloor: layout.listPaneWidth,
    listPaneCeiling: layout.listPaneWidth,
    revision: 0,
  });
  if (
    Platform.OS === "android" &&
    (listPaneSizing.viewportWidth !== viewportWidth ||
      listPaneSizing.workspacePage !== workspacePage ||
      listPaneSizing.sidebarVisible !== panes.primarySidebarVisible ||
      listPaneSizing.listPaneTarget !== layout.listPaneWidth)
  ) {
    // A book-posture hinge resizes the visible list pane instead of revealing it.
    const resizingSidebar =
      listPaneSizing.viewportWidth === viewportWidth &&
      listPaneSizing.workspacePage === workspacePage &&
      listPaneSizing.sidebarVisible &&
      panes.primarySidebarVisible &&
      listPaneSizing.listPaneTarget !== layout.listPaneWidth;
    setListPaneSizing({
      viewportWidth,
      workspacePage,
      sidebarVisible: panes.primarySidebarVisible,
      listPaneTarget: layout.listPaneWidth,
      // Retargets widen the list-width span because the animated hinge edge may still be inside it.
      listPaneFloor: resizingSidebar
        ? Math.min(listPaneSizing.listPaneFloor ?? 0, layout.listPaneWidth ?? 0)
        : layout.listPaneWidth,
      listPaneCeiling: resizingSidebar
        ? Math.max(listPaneSizing.listPaneCeiling ?? 0, layout.listPaneWidth ?? 0)
        : layout.listPaneWidth,
      revision: listPaneSizing.revision + 1,
    });
  }
  const settleListPane = (revision: number) => {
    setListPaneSizing((current) =>
      current.revision !== revision ||
      (current.listPaneFloor === current.listPaneTarget &&
        current.listPaneCeiling === current.listPaneTarget)
        ? current
        : {
            ...current,
            listPaneFloor: current.listPaneTarget,
            listPaneCeiling: current.listPaneTarget,
          },
    );
  };
  const listPaneFloor = listPaneSizing.listPaneFloor ?? 0;
  const listPaneCeiling = listPaneSizing.listPaneCeiling ?? 0;
  const listPaneRevision = listPaneSizing.revision;
  // Android lays the content out at its new width as soon as a pane toggles, then holds it
  // against the edge that stays put while the other one slides, so nothing reflows after the
  // panes land. A sliding sidebar uncovers the strip it is about to fill, or covers the content
  // until it is gone.
  const contentLeftTarget = sidebarFloats
    ? navigationRailWidth
    : navigationRailWidth +
      (shouldRenderPrimarySidebar && !workspacePage && panes.primarySidebarVisible
        ? (layout.listPaneWidth ?? 0) + (layout.listPaneGap ?? 0)
        : 0);
  const [contentAnchor, setContentAnchor] = useState({
    viewportWidth,
    left: contentLeftTarget,
    inspector: inspectorColumnTargetWidth,
    end: false,
  });
  if (
    Platform.OS === "android" &&
    (contentAnchor.viewportWidth !== viewportWidth ||
      contentAnchor.left !== contentLeftTarget ||
      contentAnchor.inspector !== inspectorColumnTargetWidth)
  ) {
    setContentAnchor({
      viewportWidth,
      left: contentLeftTarget,
      inspector: inspectorColumnTargetWidth,
      end:
        contentAnchor.viewportWidth === viewportWidth &&
        contentAnchor.inspector === inspectorColumnTargetWidth,
    });
  }

  const sidebarWidth = panes.primarySidebarVisible ? sidebarSlotWidth : 0;
  const renderedSidebarWidth = useSharedValue(sidebarWidth);
  const renderedRailWidth = useSharedValue(navigationRailWidth);
  const appliedViewportWidth = useRef(viewportWidth);
  const animatedViewportWidth = useSharedValue(viewportWidth);
  const leavingWorkspacePage = useRef(false);
  // The slide starts after the commit that lays the pane out, not in the press handler: Reanimated
  // commits the shadow tree every frame, and that starves a large React commit until it stops.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated rail and sidebar width shared values toward the layout's targets
  useEffect(() => {
    if (nativeWorkspace || iosPhone) return;
    if (wrapAndroidColumns) {
      // Nothing slides while the columns wrap; the strip starts from here when it takes over.
      appliedViewportWidth.current = viewportWidth;
      leavingWorkspacePage.current = false;
      renderedRailWidth.set(navigationRailWidth);
      renderedSidebarWidth.set(sidebarWidth);
      animatedViewportWidth.set(viewportWidth);
      return;
    }
    const viewportResized =
      Platform.OS === "android" && appliedViewportWidth.current !== viewportWidth;
    appliedViewportWidth.current = viewportWidth;
    renderedRailWidth.set(
      viewportResized
        ? navigationRailWidth
        : withTiming(navigationRailWidth, WORKSPACE_PANE_TIMING),
    );
    // A workspace page hides the sidebar through React instead, in the same commit that mounts
    // the page. Animating it here would hide it a few frames before the page appears.
    if (workspacePage) {
      animatedViewportWidth.set(viewportWidth);
      leavingWorkspacePage.current = true;
      return;
    }
    const snap = viewportResized || leavingWorkspacePage.current;
    leavingWorkspacePage.current = false;
    if (snap) {
      renderedSidebarWidth.set(sidebarWidth);
      animatedViewportWidth.set(viewportWidth);
      return;
    }
    renderedSidebarWidth.set(
      withTiming(sidebarWidth, WORKSPACE_PANE_TIMING, (finished) => {
        // Only a hinge resize widens the list's span; a toggle has nothing to settle.
        if (finished && Platform.OS === "android" && listPaneFloor !== listPaneCeiling) {
          runOnJS(settleListPane)(listPaneRevision);
        }
      }),
    );
  }, [
    nativeWorkspace,
    iosPhone,
    wrapAndroidColumns,
    navigationRailWidth,
    sidebarWidth,
    animatedViewportWidth,
    renderedSidebarWidth,
    renderedRailWidth,
    settleListPane,
    listPaneFloor,
    listPaneCeiling,
    listPaneRevision,
    viewportWidth,
    workspacePage,
  ]);
  const visibleSidebarWidth = useDerivedValue(() =>
    Platform.OS === "android" && animatedViewportWidth.value !== viewportWidth
      ? sidebarWidth
      : renderedSidebarWidth.value,
  );
  const railAnimatedStyle = useAnimatedStyle(() => ({ width: renderedRailWidth.value }));
  const floatingSidebarAnimatedStyle = useAnimatedStyle(() => ({
    left: sidebarFloats ? renderedRailWidth.value : 0,
  }));
  const floatingSidebarOpen = sidebarFloats && panes.primarySidebarVisible;
  // Its own value, so a sidebar that was beside a list doesn't dim the page as it leaves.
  const scrimOpacity = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated scrim with the floating sidebar
  useEffect(() => {
    scrimOpacity.set(withTiming(floatingSidebarOpen ? 0.32 : 0, WORKSPACE_PANE_TIMING));
  }, [floatingSidebarOpen, scrimOpacity]);
  const scrimAnimatedStyle = useAnimatedStyle(() => ({ opacity: scrimOpacity.value }));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Back closes a floating sidebar before it leaves the page
  useEffect(() => {
    if (!floatingSidebarOpen || nativeWorkspace) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // A sheet or modal over the workspace takes Back first.
      const state = rootStackState(navigation);
      if (state && workspaceRoutesOf(state.routes.slice(0, state.index + 1)).overlays.length > 0) {
        return false;
      }
      setPrimarySidebarVisible(false);
      return true;
    });
    return () => subscription.remove();
  }, [floatingSidebarOpen, nativeWorkspace, navigation, setPrimarySidebarVisible]);
  // Showing or hiding the sidebar clips a fixed-width list. A hinge resize instead tracks the
  // animated edge, so the header actions slide with it rather than jumping or being covered.
  const listPaneGap = layout.listPaneGap ?? 0;
  // Android phones move between the wrapped columns and the strip. Reanimated keeps the last values
  // of a style that is removed, so these styles stay attached and return the wrapped geometry.
  const listPaneAnimatedStyle = useAnimatedStyle(() => ({
    width: wrapAndroidColumns
      ? phoneSidebarWidth
      : Math.min(
          listPaneCeiling,
          Math.max(
            listPaneFloor,
            (stripSidebar ? sidebarSlotWidth : visibleSidebarWidth.value) - listPaneGap,
          ),
        ),
  }));
  // How far the strip has slid: 0 with the sidebar shown, minus its width with it gone.
  const stripOffset = useDerivedValue(() =>
    stripSidebar ? visibleSidebarWidth.value - sidebarSlotWidth : 0,
  );
  const sidebarAnimatedStyle = useAnimatedStyle(() => ({
    // Fading a UIKit glass ancestor can leave remounted header effects missing.
    opacity:
      wrapAndroidColumns || stripSidebar || Platform.OS === "ios" || floatingTabsEnabled
        ? 1
        : Math.min(1, visibleSidebarWidth.value / 80),
    width: wrapAndroidColumns
      ? wrappedSidebarWidth
      : stripSidebar
        ? sidebarSlotWidth
        : visibleSidebarWidth.value,
    flexShrink: stripSidebar ? 0 : 1,
    transform: [{ translateX: stripOffset.value }],
  }));

  // Clip the navigator at its settled width so native headers and markdown reflow only once per pane toggle.
  const renderedInspectorWidth = useSharedValue(inspectorColumnTargetWidth);
  const renderedContentWidth = useDerivedValue(() =>
    Math.max(
      0,
      viewportWidth -
        renderedRailWidth.value -
        (workspacePage || sidebarFloats ? 0 : visibleSidebarWidth.value) -
        renderedInspectorWidth.value,
    ),
  );
  // Android can resize the native row before React removes its split panes on a fold.
  const androidSplit = Platform.OS === "android" && layout.usesSplitView;
  // In the strip the column itself slides with the sidebar: Android only delivers touches inside a
  // parent's bounds, so content may not slide out of its column. Every branch sets every key:
  // Reanimated keeps a key a branch drops, so a fold mid-slide would leave the column shifted.
  const androidContentSlotStyle = useAnimatedStyle(() =>
    wrapAndroidColumns
      ? {
          width: wrappedDetailWidth,
          marginRight: contentEndGap,
          transform: [{ translateX: 0 }],
        }
      : !androidSplit
        ? { width: "100%" as const, marginRight: 0, transform: [{ translateX: 0 }] }
        : stripSidebar
          ? {
              // Wide enough for the pane at either width; the margin gives the sidebar's share
              // back to the row, so a column after it stays put while the strip slides.
              width: Math.max(
                0,
                viewportWidth - renderedRailWidth.value - renderedInspectorWidth.value,
              ),
              marginRight: -sidebarSlotWidth,
              transform: [{ translateX: stripOffset.value }],
            }
          : { width: renderedContentWidth.value, marginRight: 0, transform: [{ translateX: 0 }] },
  );
  // While the sidebar animates, clip the settled navigator instead of reflowing its text every frame.
  // In the strip it lifts entirely: the content outgrows its column, and a cap that follows
  // React's width would clip the wider layout for the frame it lands.
  const androidNavigatorLimit = useAnimatedStyle(() => ({
    maxWidth: stripSidebar
      ? viewportWidth
      : !wrapAndroidColumns &&
          androidSplit &&
          contentTargetWidth !== null &&
          renderedContentWidth.value < contentTargetWidth
        ? contentTargetWidth
        : ("100%" as const),
  }));

  // Rotating flips the overlay; until the new size reaches JS, predict the reset above.
  const sidebarOverRotates =
    nativeWorkspace && nativeMetrics?.hasHinge === true && layout.usesSplitView;
  // The current orientation's panes already account for an inspector that needs the sidebar's room.
  const sidebarInLandscape =
    baseLayout.variant === "medium"
      ? primarySidebarPinned || primarySidebarPreferredVisible
      : panes.primarySidebarVisible;
  const sidebarInPortrait =
    primarySidebarPinned || (baseLayout.variant === "medium" && overlaySidebar.visible);
  const sidebarByOrientation = useMemo(
    () =>
      sidebarOverRotates ? { landscape: sidebarInLandscape, portrait: sidebarInPortrait } : null,
    [sidebarInLandscape, sidebarInPortrait, sidebarOverRotates],
  );

  const actions = useStableActions({
    startNewTask: handleStartNewTask,
    selectDetail: handleSelectDetail,
    registerWorkspaceInspector,
    setPrimarySidebarSearchQuery,
    showInspector,
    closeInspectorSheet: () => {
      // Under another route the sheet is hidden but remembered, so `inspectorSheetOpen` is false.
      if (!fileInspector.supported && inspectorSheetRoute !== null) dismissInspectorSheet();
    },
    toggleAuxiliaryPane,
    togglePrimarySidebar,
    revealPrimarySidebar,
    setPrimarySidebarVisible,
    closeThreadList: threadList.close,
    openWorkspaceTab,
    setAuxiliaryPaneWidth: setInspectorWidth,
    setNativeInspectorWidth: (width: number) =>
      setNativeInspectorWidthFraction(inspectorWidthFor(width / viewportWidth) / viewportWidth),
  });
  const contextValue = useMemo(
    () => ({
      ...actions,
      layout,
      nativeInspectorWidth,
      workspacePageWidth,
      workspaceWidth: viewportWidth,
      threadListSlides,
    }),
    [actions, layout, nativeInspectorWidth, workspacePageWidth, viewportWidth, threadListSlides],
  );
  const sidebarToggleable = layout.usesSplitView && !primarySidebarPinned && !workspacePage;
  const paneState = useMemo(
    () => ({
      panes,
      fileInspector,
      primarySidebarSearchQuery,
      sidebarToggleable,
      sidebarByOrientation,
      inspectorSheetOpen,
    }),
    [
      panes,
      fileInspector,
      primarySidebarSearchQuery,
      sidebarToggleable,
      sidebarByOrientation,
      inspectorSheetOpen,
    ],
  );

  const disablePanelSwipe =
    props.workspaceRouteName !== "Thread" ||
    inspectorSheetOpen ||
    panes.auxiliaryPaneVisible ||
    (threadList.list !== null && threadList.list.phase !== "closed");
  const withInspectorSheet = (page: ReactNode) => (
    <WorkspacePanelSwipe disabled={disablePanelSwipe} rightInset={rightInset}>
      <WorkspaceInspectorSheet
        open={inspectorSheetOpen}
        onClose={dismissInspectorSheet}
        content={workspaceInspector?.content}
        routeKey={workspaceInspector?.routeKey}
      >
        {page}
      </WorkspaceInspectorSheet>
    </WorkspacePanelSwipe>
  );
  if (nativeWorkspace) {
    return (
      <HomeListOptionsProvider
        projectGroupingMode={projectGroupingMode}
        savedFilters={props.savedThreadListFilters}
      >
        <AdaptiveWorkspaceContext value={contextValue}>
          <WorkspacePaneStateContext value={paneState}>
            <NativeWorkspaceInspectorContext
              value={{
                routeKey: workspaceInspector?.routeKey,
                // Without a column the sheet shows it; the hidden native column must not mount it too.
                content: fileInspector.supported ? workspaceInspector?.content : undefined,
                visible: inspectorColumnTargetWidth > 0,
              }}
            >
              {withInspectorSheet(props.children)}
            </NativeWorkspaceInspectorContext>
          </WorkspacePaneStateContext>
        </AdaptiveWorkspaceContext>
      </HomeListOptionsProvider>
    );
  }
  const renderSidebar = (sidebar?: ReactNode) =>
    iosPhone || (shouldRenderPrimarySidebar && layout.listPaneWidth !== null) ? (
      <Animated.View
        key="sidebar"
        className="self-stretch overflow-hidden android:shrink"
        accessibilityElementsHidden={workspacePage || !panes.primarySidebarVisible}
        collapsable={false}
        importantForAccessibility={
          !workspacePage && panes.primarySidebarVisible ? "auto" : "no-hide-descendants"
        }
        pointerEvents={!workspacePage && panes.primarySidebarVisible ? "auto" : "none"}
        // Under a workspace page the sidebar leaves the row but keeps its size, so its
        // lists never lay out at zero size and are ready, unchanged, on the way back. The
        // content pane, laid out after it, covers it, in the same mount as the page.
        style={[
          workspacePage ? { position: "absolute", top: 0, bottom: 0, left: 0 } : null,
          sidebarFloats
            ? { position: "absolute", top: 0, bottom: 0, zIndex: 2, elevation: 8 }
            : null,
          floatingSidebarAnimatedStyle,
          wrapColumns
            ? {
                height: "100%",
                marginLeft: navigationRailWidth,
              }
            : null,
          iosPhone ? { width: wrappedSidebarWidth } : sidebarAnimatedStyle,
        ]}
      >
        <Animated.View
          className={phoneSidebarDock ? "flex-1 bg-drawer" : "flex-1"}
          style={iosPhone ? { width: phoneSidebarWidth } : listPaneAnimatedStyle}
        >
          <PaneContext value="sidebar">
            <RenderErrorBoundary
              renderFallback={(fallback) => (
                <RenderFailureView
                  {...fallback}
                  title={gt`The sidebar couldn't be displayed`}
                  exit={{ label: gt`Open settings`, onPress: handleOpenSettings }}
                />
              )}
            >
              {/* Without a sidebar route (iPadOS before 26) the columns draw the thread list. */}
              {sidebar ?? (
                <WorkspaceThreadSidebar width={iosPhone ? phoneSidebarWidth : undefined} />
              )}
            </RenderErrorBoundary>
          </PaneContext>
          {phoneSidebarDock ? <WorkspaceTabDock placement="column" /> : null}
          {/* Keep the pill under the content throughout the sidebar's clipping animation. */}
          {floatingTabsEnabled && !workspacePage && layout.listPaneWidth !== null ? (
            <FloatingWorkspaceTabs
              paneWidth={layout.listPaneWidth}
              onNewThread={handleStartNewTask}
              onSelect={revealPrimarySidebar}
            />
          ) : null}
        </Animated.View>
      </Animated.View>
    ) : null;
  const renderDetail = (children: ReactNode) => (
    <Animated.View
      key="detail"
      className={
        Platform.OS === "android"
          ? "max-w-full shrink-0 overflow-hidden bg-header"
          : iosPhone
            ? "overflow-hidden bg-screen"
            : "flex-1 overflow-hidden bg-screen"
      }
      style={[
        wrapColumns ? { height: "100%", maxWidth: "100%", flexShrink: 0, flexGrow: 1 } : null,
        iosPhone
          ? { width: wrappedDetailWidth }
          : Platform.OS === "android"
            ? androidContentSlotStyle
            : null,
      ]}
      collapsable={false}
      importantForAccessibility={floatingSidebarOpen ? "no-hide-descendants" : "auto"}
      accessibilityElementsHidden={floatingSidebarOpen}
    >
      <Animated.View
        collapsable={false}
        style={[
          !wrapColumns && contentTargetWidth !== null
            ? {
                flex: 1,
                width: contentTargetWidth,
                // The strip's column is wider than the pane; the pane sits at its start.
                alignSelf: contentAnchor.end && !stripSidebar ? "flex-end" : "flex-start",
                marginRight: contentAnchor.end && !stripSidebar ? contentEndGap : 0,
              }
            : { flex: 1 },
          Platform.OS === "android" ? androidNavigatorLimit : undefined,
        ]}
      >
        {/* Android holds the content still, so its floating controls keep its width. */}
        <WorkspaceContentWidthContext
          value={
            layout.usesSplitView && Platform.OS !== "android" && !iosPhone
              ? renderedContentWidth
              : null
          }
        >
          {/* On split exit the feed's last measured width still belongs to the old pane. */}
          <WorkspaceSettledContentWidthContext
            value={Platform.OS === "android" ? (contentTargetWidth ?? viewportWidth) : null}
          >
            {/* Compact Settings keeps the bottom navigation under all of its pages. */}
            <SafeAreaInsetsContext value={contentInsets}>
              <AndroidHomeFabLayout
                disabled={!(compactAndroidSettings || (layout.usesSplitView && workspacePage))}
                sidebar={layout.usesSplitView}
                paneWidth={layout.usesSplitView ? (layout.listPaneWidth ?? undefined) : undefined}
                reserveSafeAreaBottom={
                  compactAndroidSettings || (layout.usesSplitView && workspacePage)
                }
                onStartNewTask={handleStartNewTask}
              >
                <View className="flex-1">
                  <PaneContext value="content">
                    <SettingsWorkspaceLayout>{children}</SettingsWorkspaceLayout>
                  </PaneContext>
                </View>
              </AndroidHomeFabLayout>
            </SafeAreaInsetsContext>
            {floatingTabsEnabled &&
            (compactAndroidSettings || (layout.usesSplitView && workspacePage)) ? (
              <FloatingWorkspaceTabs
                paneWidth={layout.usesSplitView ? (layout.listPaneWidth ?? undefined) : undefined}
                fillWidth={compactAndroidSettings}
                onNewThread={handleStartNewTask}
              />
            ) : compactAndroidSettings ? (
              <AndroidWorkspaceNavigation onNewThread={handleStartNewTask} />
            ) : null}
          </WorkspaceSettledContentWidthContext>
        </WorkspaceContentWidthContext>
      </Animated.View>
    </Animated.View>
  );
  const renderColumns = (children: ReactNode, sidebar?: ReactNode) =>
    withInspectorSheet(
      <SafeAreaInsetsContext value={columnInsets}>
        <View
          testID="adaptive-workspace-layout"
          className={Platform.OS === "android" ? "flex-1 flex-row bg-header" : "flex-1 flex-row"}
          style={[
            !iosPhone && { marginLeft: leftInset, marginRight: rightInset },
            // The strip slides the sidebar out to the left; clip it here, not in the cutout's margin.
            stripSidebar && { overflow: "hidden" },
            wrapAndroidColumns && {
              flexDirection: "row-reverse",
              flexWrap: "wrap",
              overflow: "hidden",
            },
          ]}
        >
          <AndroidHingeObserver onChange={handleHingeChange} />
          {iosPhone ? (
            // The side panel takes the right edge's inset itself, so the chat beside it ends at the divider.
            <SafeAreaView
              edges={
                inspectorActive &&
                workspaceInspector?.content !== undefined &&
                panes.auxiliaryPaneVisible &&
                panes.auxiliaryPaneWidth !== null
                  ? ["left"]
                  : ["left", "right"]
              }
              style={{
                flex: 1,
                flexDirection: "row-reverse",
                flexWrap: "wrap",
                overflow: "hidden",
              }}
            >
              {renderDetail(children)}
              {renderSidebar(sidebar)}
            </SafeAreaView>
          ) : wrapAndroidColumns ? (
            <>
              {renderDetail(children)}
              {renderSidebar(sidebar)}
            </>
          ) : (
            <>
              {shouldRenderNavigationRail ? (
                <Animated.View className="shrink self-stretch" style={railAnimatedStyle} />
              ) : null}
              {renderSidebar(sidebar)}
              {renderDetail(children)}
            </>
          )}
          {sidebarFloats ? (
            <Animated.View
              className="absolute inset-0 bg-black"
              pointerEvents={floatingSidebarOpen ? "auto" : "none"}
              style={[{ zIndex: 1 }, scrimAnimatedStyle]}
            >
              <Pressable
                accessibilityLabel={gt`Hide sidebar`}
                className="flex-1"
                onPress={() => setPrimarySidebarVisible(false)}
              />
            </Animated.View>
          ) : null}
          <PaneContext value="inspector">
            <WorkspaceInspectorPane
              renderedInspectorWidth={renderedInspectorWidth}
              edgeInset={iosPhone ? rightInset : 0}
              floating={wrapAndroidColumns}
              active={workspaceInspector?.active ?? false}
              panes={panes}
              content={workspaceInspector?.content}
              setAuxiliaryPaneWidth={setInspectorWidth}
              maximizedWidth={iosPhone ? windowWidth : width}
              maximizedLeadingInset={iosPhone ? leftInset : 0}
              onClose={dismissInspectorSheet}
              onClosed={handleWorkspaceInspectorClosed}
            />
          </PaneContext>
          {shouldRenderNavigationRail && navigationRailWidth > 0 ? (
            // Its trailing inset clips the old rail as soon as Android fits the workspace to a cover display.
            <View
              className="absolute inset-y-0 left-0 overflow-hidden"
              style={[
                railOverlay
                  ? { right: 0 }
                  : { right: viewportWidth - navigationRailWidth, maxWidth: navigationRailWidth },
                sidebarFloats ? { zIndex: 3, elevation: 8 } : null,
              ]}
            >
              <AndroidWorkspaceNavigation
                onNewThread={handleStartNewTask}
                rail
                onSelect={revealPrimarySidebar}
                onOverlayChange={setRailOverlay}
              />
            </View>
          ) : null}
        </View>
      </SafeAreaInsetsContext>,
    );

  const withThreadList = (page: ReactNode, sidebar?: ReactNode) =>
    isPad ? (
      <>{page}</>
    ) : (
      <ThreadListPanel controls={threadList} sidebar={sidebar} dock={phoneSidebarDock}>
        {page}
      </ThreadListPanel>
    );

  return (
    <HomeListOptionsProvider
      projectGroupingMode={projectGroupingMode}
      savedFilters={props.savedThreadListFilters}
    >
      <AdaptiveWorkspaceContext value={contextValue}>
        <WorkspacePaneStateContext value={paneState}>
          <WindowHingeContext value={windowHinge}>
            {usesPresentationHost ? (
              <WorkspaceColumnsRendererContext
                value={(children, sidebar) =>
                  withThreadList(renderColumns(children, sidebar), sidebar)
                }
              >
                {props.children}
              </WorkspaceColumnsRendererContext>
            ) : (
              <View className="flex-1 bg-screen">
                {withThreadList(renderColumns(props.children))}
              </View>
            )}
          </WindowHingeContext>
        </WorkspacePaneStateContext>
      </AdaptiveWorkspaceContext>
    </HomeListOptionsProvider>
  );
}
