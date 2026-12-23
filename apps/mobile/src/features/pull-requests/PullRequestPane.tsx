import {
  BaseNavigationContainer,
  createNavigatorFactory,
  NavigationIndependentTree,
  StackActions,
  StackRouter,
  useIsFocused,
  useNavigation,
  useNavigationBuilder,
  useNavigationContainerRef,
  useRoute,
  type NavigationState,
  type NavigatorTypeBagBase,
  type ParamListBase,
  type StackActionHelpers,
  type StackNavigationState,
  type StackRouterOptions,
  type StaticConfig,
  type TypedNavigator,
} from "@react-navigation/native";
import type {
  NativeStackNavigationEventMap,
  NativeStackNavigationOptions,
  NativeStackNavigatorProps,
  NativeStackTypeBag,
} from "@react-navigation/native-stack";
import {
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ContextType,
  type ReactNode,
} from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  makeMutable,
  runOnJS,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { useHardwareBack } from "../../lib/backHandler";
import { useMobileNavigationTheme } from "../../lib/useMobileNavigationTheme";
import { WorkspaceSlotOptionsContext } from "../../native/v5-workspace-context";
import { InspectorSwipeBackContext } from "../layout/inspector-swipe-back-context";
import { InspectorSheetContext } from "../layout/workspace-inspector-sheet";
import { useWorkspacePaneState } from "../layout/adaptive-workspace-context";
import { PullRequestGuideStopScreen } from "./guide/PullRequestGuideScreen";
import { PullRequestDiscussionScreen } from "./PullRequestDiscussionScreen";
import { PullRequestFilesSheet } from "./PullRequestFiles";
import {
  PullRequestPaneContext,
  PullRequestPaneShownContext,
  registerPullRequestPane,
} from "./pullRequestPaneContext";
import { PullRequestFileRouteScreen } from "./PullRequestFileScreen";
import { PullRequestRouteScreen } from "./PullRequestRouteScreen";
import type { ThreadInspectorTarget } from "../threads/thread-inspector-navigation";
import type {
  PullRequestDiffParams,
  PullRequestFileParams,
  PullRequestOriginThread,
  PullRequestParams,
} from "./usePullRequestDiff";

type PaneParamList = {
  PullRequest: PullRequestParams;
  PullRequestFile: PullRequestFileParams;
  PullRequestFiles: PullRequestDiffParams;
  PullRequestGuideStop: Parameters<typeof PullRequestGuideStopScreen>[0]["route"]["params"];
  PullRequestDiscussion: Parameters<typeof PullRequestDiscussionScreen>[0]["route"]["params"];
};

// The panel's bar merges what it is given, so a screen starts from an empty one.
const EMPTY_BAR = {
  headerShown: true,
  headerSearchBarOptions: undefined,
  unstable_headerLeftItems: () => [],
  unstable_headerRightItems: () => [],
  unstable_headerToolbarItems: () => [],
};

/** Keeps every screen's bar and gives the panel only the top screen's. */
function useScreenBars(activeKey: string | undefined) {
  const panel = use(WorkspaceSlotOptionsContext);
  const active = useRef(activeKey);
  const [bars] = useState(() => new Map<string, object>());
  const slot = useMemo(
    () =>
      panel && {
        byRoute: panel.byRoute,
        set: (routeKey: string, options: object) => {
          bars.set(routeKey, { ...bars.get(routeKey), ...options });
          if (routeKey === active.current) panel.set(routeKey, options);
        },
      },
    [bars, panel],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the panel's native bar to the screen that came on top, after both screens wrote theirs
  useLayoutEffect(() => {
    active.current = activeKey;
    if (activeKey !== undefined) panel?.set(activeKey, { ...EMPTY_BAR, ...bars.get(activeKey) });
  }, [activeKey, bars, panel]);
  return slot;
}

interface PaneSwipe {
  /** The screen being swiped away. Only it moves, so the one it uncovers never jumps. */
  readonly routeKey: SharedValue<string | null>;
  readonly x: SharedValue<number>;
  readonly width: SharedValue<number>;
}

function swipeBackGesture(input: {
  readonly topKey: string | undefined;
  readonly enabled: boolean;
  readonly swipe: PaneSwipe;
  readonly inspectorSwipes: ContextType<typeof InspectorSwipeBackContext>;
  readonly onDismissed: (routeKey: string) => void;
}) {
  const { topKey, enabled, swipe, inspectorSwipes, onDismissed } = input;
  const pan = () => {
    const gesture = Gesture.Pan()
      .enabled(enabled)
      .failOffsetY([-16, 16])
      .onStart(() => {
        swipe.x.set(0);
        swipe.routeKey.set(topKey ?? null);
      })
      .onUpdate((event) => {
        swipe.x.set(Math.max(0, event.translationX));
      })
      .onEnd((event) => {
        const dismiss = event.translationX > swipe.width.get() / 3 || event.velocityX > 800;
        swipe.x.set(
          withTiming(dismiss ? swipe.width.get() : 0, { duration: 220 }, (finished) => {
            if (dismiss && finished && topKey !== undefined) runOnJS(onDismissed)(topKey);
          }),
        );
      });
    // Neither swipe outranks the other by itself, and both would claim the touch at once.
    return enabled ? gesture.blocksExternalGesture(...inspectorSwipes) : gesture;
  };
  // It needs more travel than a scroll view, so a sideways scroller wins its own drags, except
  // from the leading edge.
  const content = pan().activeOffsetX([-20, 20]);
  const edge = pan().hitSlop({ left: 0, width: 24 }).activeOffsetX(8);
  return Gesture.Race(edge, content);
}

/** On iOS a rightward swipe slides the top screen off the one under it, as on a pushed screen. */
function useSwipeBack(
  topKey: string | undefined,
  canGoBack: boolean,
  navigation: {
    readonly getState: () => NavigationState;
    readonly goBack: () => void;
  },
) {
  const inspectorSwipes = use(InspectorSwipeBackContext);
  const enabled = Platform.OS === "ios" && canGoBack;
  // State rather than `useSharedValue`, which would have the compiler rebuild the gesture on every
  // render, also in the middle of a swipe.
  const [swipe] = useState((): PaneSwipe => ({
    routeKey: makeMutable<string | null>(null),
    x: makeMutable(0),
    width: makeMutable(0),
  }));
  const onDismissed = (key: string) => {
    const current = navigation.getState();
    // The header's Back may have closed it while it was still sliding.
    if (current.routes[current.index]?.key === key) navigation.goBack();
  };
  const gesture = swipeBackGesture({
    topKey,
    enabled,
    swipe,
    inspectorSwipes,
    onDismissed,
  });
  return { enabled, gesture, swipe };
}

function PaneScreen(props: {
  readonly routeKey: string;
  readonly active: boolean;
  readonly visible: boolean;
  readonly swipe: PaneSwipe;
  readonly children: ReactNode;
}) {
  const { active, routeKey, swipe } = props;
  const swipeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipe.routeKey.get() === routeKey ? swipe.x.get() : 0 }],
  }));
  return (
    <Animated.View
      // Flattening it when shown would move its mounted children, which crashes Android.
      collapsable={false}
      // The screen under it stays drawn, and a sheet's own background lets some of it through.
      className="bg-screen"
      style={[StyleSheet.absoluteFill, { opacity: props.visible ? 1 : 0 }, swipeStyle]}
      pointerEvents={active ? "auto" : "none"}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
    >
      {props.children}
    </Animated.View>
  );
}

/** A stack drawn in place: screens under the top one stay mounted, so going back finds them as left. */
function PaneNavigator({
  id,
  initialRouteName,
  UNSTABLE_routeNamesChangeBehavior,
  children,
  layout,
  screenListeners,
  screenOptions,
  screenLayout,
  UNSTABLE_router,
}: NativeStackNavigatorProps) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder<
    StackNavigationState<ParamListBase>,
    StackRouterOptions,
    StackActionHelpers<ParamListBase>,
    NativeStackNavigationOptions,
    NativeStackNavigationEventMap & {
      focus: { data: undefined };
      blur: { data: undefined };
    }
  >(StackRouter, {
    id,
    initialRouteName,
    UNSTABLE_routeNamesChangeBehavior,
    children,
    layout,
    screenListeners,
    screenOptions,
    screenLayout,
    UNSTABLE_router,
  });
  const activeKey = state.routes[state.index]?.key;
  const slot = useScreenBars(activeKey);
  const swipeBack = useSwipeBack(activeKey, state.index > 0, navigation);
  const shown = use(PullRequestPaneShownContext);
  const wasShown = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an independent navigator never hears that its host lost focus, so its screens' focus effects are told here
  useEffect(() => {
    if (wasShown.current === shown) return;
    wasShown.current = shown;
    navigation.emit({ type: shown ? "focus" : "blur", target: activeKey });
  }, [activeKey, navigation, shown]);
  return (
    <NavigationContent>
      <WorkspaceSlotOptionsContext value={slot}>
        <GestureDetector gesture={swipeBack.gesture}>
          <View
            collapsable={false}
            style={StyleSheet.absoluteFill}
            onLayout={(event) => swipeBack.swipe.width.set(event.nativeEvent.layout.width)}
          >
            {state.routes.map((route, index) => {
              const active = route.key === activeKey;
              return (
                <PaneScreen
                  key={route.key}
                  routeKey={route.key}
                  active={active}
                  // The swipe uncovers the screen under the top one.
                  visible={active || (swipeBack.enabled && index === state.index - 1)}
                  swipe={swipeBack.swipe}
                >
                  {descriptors[route.key]?.render()}
                </PaneScreen>
              );
            })}
          </View>
        </GestureDetector>
      </WorkspaceSlotOptionsContext>
    </NavigationContent>
  );
}

type PaneTypeBag<ParamList extends ParamListBase> = Omit<
  NativeStackTypeBag<ParamList, undefined>,
  "Navigator"
> & { Navigator: typeof PaneNavigator };

function createPaneNavigator<
  const ParamList extends ParamListBase,
  const TypeBag extends NavigatorTypeBagBase = PaneTypeBag<ParamList>,
  const Config extends StaticConfig<TypeBag> = StaticConfig<TypeBag>,
>(config?: Config): TypedNavigator<TypeBag, Config> {
  return createNavigatorFactory(PaneNavigator)(config);
}

const Pane = createPaneNavigator<PaneParamList>();

/**
 * Hardware back through the panel's own screens. Rendered before them, so what a screen registers
 * (closing a search, say) is always newer and gets Back first, also when the panel shows again.
 */
function PaneBack(props: { readonly active: boolean; readonly onBack: () => boolean }) {
  useHardwareBack(props.active, props.onBack);
  return null;
}

/**
 * A change request in a thread's side panel. What is read beside the chat (its diff,
 * files, guide stops and discussions) opens inside the panel; every other screen opens on the host.
 */
export function PullRequestPane(props: {
  readonly params: PullRequestParams;
  readonly thread: PullRequestOriginThread;
}) {
  const { params } = props;
  const { environmentId, threadId } = props.thread;
  const host = useNavigation();
  const hostRoute = useRoute();
  const hostKey = hostRoute.key;
  const chosen = (hostRoute.params as { readonly inspector?: ThreadInspectorTarget } | undefined)
    ?.inspector;
  const focused = useIsFocused();
  const { panes } = useWorkspacePaneState();
  const inSheet = use(InspectorSheetContext) !== null;
  const shown =
    chosen?.pullRequest === params && focused && (panes.auxiliaryPaneVisible || inSheet);
  const theme = useMobileNavigationTheme();
  const container = useNavigationContainerRef<PaneParamList>();
  const [depth, setDepth] = useState(1);
  const [initialParams] = useState({ ...params, originThread: props.thread });
  const openedParams = useRef(params);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a link to the change request already in the panel brings its own navigator back to the overview, at the link's anchor
  useEffect(() => {
    if (openedParams.current === params) return;
    openedParams.current = params;
    // A stacked change request may be on top of this one.
    if (container.canGoBack()) container.dispatch(StackActions.popToTop());
    container.dispatch(
      StackActions.popTo("PullRequest", { ...params, originThread: { environmentId, threadId } }),
    );
  }, [container, environmentId, params, threadId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers this panel for sheets over the thread for as long as it is mounted
  useEffect(
    () =>
      registerPullRequestPane(hostKey, (file) =>
        container.dispatch(StackActions.push("PullRequestFile", file)),
      ),
    [container, hostKey],
  );
  const goBack = () => {
    if (!container.canGoBack()) return false;
    container.goBack();
    return true;
  };
  const shownNow = useRef(shown);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets work that outlives a render ask whether the panel still shows
  useLayoutEffect(() => {
    shownNow.current = shown;
  }, [shown]);
  const pane = useMemo(
    () => ({
      thread: { environmentId, threadId },
      onMaximize: (route: { readonly name: string; readonly params?: object }) =>
        host.dispatch(StackActions.push(route.name, route.params)),
      isShown: () => shownNow.current,
    }),
    [environmentId, host, threadId],
  );
  return (
    <PullRequestPaneContext value={pane}>
      <PullRequestPaneShownContext value={shown}>
        <PaneBack active={shown && depth > 1} onBack={goBack} />
        <NavigationIndependentTree>
          <BaseNavigationContainer
            ref={container}
            theme={theme}
            onStateChange={(state) => setDepth(state?.routes.length ?? 1)}
            onUnhandledAction={host.dispatch}
          >
            <Pane.Navigator>
              <Pane.Screen
                name="PullRequest"
                component={PullRequestRouteScreen}
                initialParams={initialParams}
              />
              <Pane.Screen name="PullRequestFile" component={PullRequestFileRouteScreen} />
              <Pane.Screen name="PullRequestFiles" component={PullRequestFilesSheet} />
              <Pane.Screen name="PullRequestGuideStop" component={PullRequestGuideStopScreen} />
              <Pane.Screen name="PullRequestDiscussion" component={PullRequestDiscussionScreen} />
            </Pane.Navigator>
          </BaseNavigationContainer>
        </NavigationIndependentTree>
      </PullRequestPaneShownContext>
    </PullRequestPaneContext>
  );
}
