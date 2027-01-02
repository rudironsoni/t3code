import { useGT } from "gt-react-native";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BackHandler, Keyboard, Platform, View } from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import {
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { PaneContext } from "../../components/ui/Pane";
import { PaneSheet } from "../../components/ui/PaneSheet";
import { RoutedFormSheetContext } from "../../components/ui/RoutedFormSheetContext";
import {
  InspectorBackContext,
  InspectorMaximizeContext,
  InspectorTabWindowContext,
} from "./inspector-bar-store";
import { InspectorPanes, InspectorTabPanes } from "./inspector-host";
import type { InspectorContent } from "./inspector-panes";
import { InspectorSwipeBackContext } from "./inspector-swipe-back-context";
import {
  dragSidePanel,
  releaseSidePanel,
  SidePanel,
  SidePanelContext,
  type SidePanelDrag,
} from "./side-panel";

/**
 * Closes the inspector sheet around the inspector, then runs `then` once it is gone: a route
 * presented over a sheet that isn't one of the stack's own would race its dismissal.
 */
export const InspectorSheetContext = createContext<((then?: () => void) => void) | null>(null);

/**
 * The inspector where the window has no column for it, around the page it belongs to. Its panes
 * draw their own bars. With a tab strip (a phone thread's surfaces) they are tabs in a side panel
 * the page slides aside for; otherwise a sheet.
 */
export function WorkspaceInspectorSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent | undefined;
  /** The route the content belongs to: the tabs keep their panes until it changes. */
  readonly routeKey: string | undefined;
  /** The page. */
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const tabs = props.content?.strip ? props.content : undefined;
  const [maximized, setMaximized] = useState(false);
  if (maximized && !(props.open && tabs)) setMaximized(false);
  return (
    <>
      <SidePanel
        side="right"
        open={props.open && tabs !== undefined}
        maximized={maximized}
        onClose={props.onClose}
        closeLabel={gt`Close panel`}
        panel={
          tabs ? (
            <InspectorTabs
              open={props.open}
              onClose={props.onClose}
              content={tabs}
              routeKey={tabs.owner ?? props.routeKey}
              maximized={maximized}
              onToggleMaximized={() => setMaximized((current) => !current)}
            />
          ) : null
        }
      >
        {props.children}
      </SidePanel>
      {tabs ? null : (
        <InspectorFormSheet open={props.open} onClose={props.onClose} content={props.content} />
      )}
    </>
  );
}

/**
 * The panes as tabs in the side panel, the strip in their bar. Closing hides them rather than
 * unmounting, so returning to a tab finds it as it was.
 */
function InspectorTabs(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent;
  readonly routeKey: string | undefined;
  readonly maximized: boolean;
  readonly onToggleMaximized: () => void;
}) {
  const panel = use(SidePanelContext);
  const [mountedRoute, setMountedRoute] = useState<string | undefined | null>(
    props.open ? props.routeKey : null,
  );
  if (props.open && mountedRoute !== props.routeKey) setMountedRoute(props.routeKey);
  // A pane opened from a list goes back to it; a list goes back to the conversation. A maximized
  // panel is restored first.
  const back = props.content.back;
  const goBack = () => {
    if (props.maximized) props.onToggleMaximized();
    else if (back) back.go();
    else props.onClose();
  };
  const closeOnBack = useEffectEvent(goBack);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android's back button goes back while a tab is open; the hidden panel stays mounted, so closing also drops a terminal's keyboard
  useEffect(() => {
    if (!props.open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      closeOnBack();
      return true;
    });
    return () => {
      subscription.remove();
      Keyboard.dismiss();
    };
  }, [props.open]);
  // On iOS a rightward swipe goes back as on a pushed screen: from anywhere over ordinary content,
  // and from the leading edge even over sideways scrollers (diffs, terminal, strip). Over a pane
  // opened from a list it slides that pane off the list; otherwise it drags the panel shut.
  const swipeX = useSharedValue(0);
  const backShown = useSharedValue(back !== undefined);
  const activePane = props.content.active;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a pane swiped away comes back in place when it is shown again, and the swipe follows whether one is under it
  useLayoutEffect(() => {
    backShown.set(back !== undefined);
    if (props.open && activePane) swipeX.set(0);
  }, [props.open, activePane, back, backShown, swipeX]);
  const paneWidth = panel?.width ?? 1;
  const closeFromSwipe = useEffectEvent(() => props.onClose());
  const backFromSwipe = useEffectEvent(() => back?.go());
  const endBackSwipe = useEffectEvent((translationX: number, velocityX: number) => {
    const dismiss = translationX > paneWidth / 3 || velocityX > 800;
    swipeX.set(
      withTiming(dismiss ? paneWidth : 0, { duration: 220 }, (finished) => {
        if (dismiss && finished) runOnJS(backFromSwipe)();
      }),
    );
  });
  // A hidden panel takes no touches, so the gesture needs no other guard.
  const [swipeRefs] = useState(() => [
    { current: undefined } as RefObject<GestureType | undefined>,
    { current: undefined } as RefObject<GestureType | undefined>,
  ]);
  const swipeBack = swipeBackGesture({
    enabled: Platform.OS === "ios" && !props.maximized,
    refs: swipeRefs,
    backShown,
    swipeX,
    panel,
    onBackEnd: endBackSwipe,
    onClosed: closeFromSwipe,
  });
  const swipeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: swipeX.get() }] }));
  if (mountedRoute === null || mountedRoute !== props.routeKey) return null;
  // Over the page the panel slides shut as what was chosen opens there; beside it, it stays,
  // restored first if it was maximized over the page.
  const close = (then?: () => void) => {
    if (!panel?.beside) props.onClose();
    else if (props.maximized) props.onToggleMaximized();
    then?.();
  };
  return (
    <GestureDetector gesture={swipeBack}>
      <View className="flex-1 bg-screen">
        {/* Null while hidden, so panes that stream (Agents, Background work) can unmount. */}
        <InspectorSheetContext value={props.open ? close : null}>
          <InspectorMaximizeContext
            value={{ maximized: props.maximized, toggle: props.onToggleMaximized }}
          >
            <RoutedFormSheetContext value={false}>
              <InspectorTabWindowContext value>
                <InspectorBackContext value={back !== undefined || props.maximized ? goBack : null}>
                  <PaneContext value="inspector">
                    <InspectorSwipeBackContext value={swipeRefs}>
                      <InspectorTabPanes
                        content={props.content}
                        // Drawn as the bar's back arrow, so it goes where the swipe goes.
                        onClose={goBack}
                        {...(back ? { activeStyle: swipeStyle } : {})}
                      />
                    </InspectorSwipeBackContext>
                  </PaneContext>
                </InspectorBackContext>
              </InspectorTabWindowContext>
            </RoutedFormSheetContext>
          </InspectorMaximizeContext>
        </InspectorSheetContext>
      </View>
    </GestureDetector>
  );
}

/**
 * Any sideways drag claims the touch, so the row under it never opens. It needs more travel than a
 * scroll view, so a sideways scroller wins its own drags. At the edge it claims first.
 */
function swipeBackGesture(input: {
  readonly enabled: boolean;
  readonly refs: ReadonlyArray<RefObject<GestureType | undefined>>;
  readonly backShown: SharedValue<boolean>;
  readonly swipeX: SharedValue<number>;
  readonly panel: SidePanelDrag | null;
  readonly onBackEnd: (translationX: number, velocityX: number) => void;
  readonly onClosed: () => void;
}) {
  const { backShown, swipeX, panel, onBackEnd, onClosed } = input;
  const pan = () =>
    Gesture.Pan()
      .enabled(input.enabled)
      .failOffsetY([-16, 16])
      .onUpdate((event) => {
        if (backShown.get()) swipeX.set(Math.max(0, event.translationX));
        else if (panel) dragSidePanel(panel, event.translationX);
      })
      .onEnd((event) => {
        if (backShown.get()) runOnJS(onBackEnd)(event.translationX, event.velocityX);
        else if (panel) releaseSidePanel(panel, event.translationX, event.velocityX, onClosed);
      });
  return Gesture.Race(
    pan().hitSlop({ left: 0, width: 24 }).activeOffsetX(8).withRef(input.refs[0]!),
    pan().activeOffsetX([-20, 20]).withRef(input.refs[1]!),
  );
}

function InspectorFormSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent | undefined;
}) {
  const insets = useSafeAreaInsets();
  // Stays mounted until the sheet has finished closing, so it doesn't empty as it slides away.
  // Each opening gets a fresh native sheet, even one that starts while the last is closing.
  const [presented, setPresented] = useState({
    open: props.open,
    mounted: props.open,
    session: 0,
  });
  if (presented.open !== props.open) {
    setPresented({
      open: props.open,
      mounted: presented.mounted || props.open,
      session: props.open ? presented.session + 1 : presented.session,
    });
  }
  const afterClose = useRef<(() => void) | null>(null);
  const closed = () => {
    setPresented((current) => ({ ...current, mounted: false }));
    const then = afterClose.current;
    afterClose.current = null;
    then?.();
  };
  const close = (then?: () => void) => {
    afterClose.current = then ?? null;
    props.onClose();
  };
  if (!presented.mounted) return null;
  return (
    <PaneSheet
      key={presented.session}
      isOpen={props.open}
      // Opens tall: its panes are working surfaces, and the grabber and close still return.
      detents={[Platform.OS === "ios" ? 1 : 0.95]}
      // The inspector's bar holds its actions, so the Duo needs no rail inside this sheet.
      prefersHorizontalBars
      onDismiss={closed}
      onNativeDismiss={() => {
        props.onClose();
        closed();
      }}
    >
      <InspectorSheetContext value={close}>
        <RoutedFormSheetContext value={false}>
          {/* The sheet starts below the status bar. */}
          <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>
            <PaneContext value="inspector">
              <InspectorPanes content={props.content} onClose={() => close()} />
            </PaneContext>
          </SafeAreaInsetsContext>
        </RoutedFormSheetContext>
      </InspectorSheetContext>
    </PaneSheet>
  );
}
