import {
  createContext,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BackHandler, Keyboard, Platform, StyleSheet, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector, type GestureType } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { PaneContext } from "../../components/ui/Pane";
import { PaneSheet } from "../../components/ui/PaneSheet";
import { RoutedFormSheetContext } from "../../components/ui/RoutedFormSheetContext";
import { InspectorTabWindowContext } from "./inspector-bar-store";
import { InspectorPanes, InspectorTabPanes } from "./inspector-host";
import type { InspectorContent } from "./inspector-panes";
import { InspectorSwipeBackContext } from "./inspector-swipe-back-context";

/**
 * Closes the inspector sheet around the inspector, then runs `then` once it is gone: a route
 * presented over a sheet that isn't one of the stack's own would race its dismissal.
 */
export const InspectorSheetContext = createContext<((then?: () => void) => void) | null>(null);

/**
 * The inspector where the window has no column for it. Its panes draw their own bars. With a tab
 * strip (a phone thread's surfaces) they are tabs filling the window; otherwise a sheet.
 */
export function WorkspaceInspectorSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent | undefined;
  /** The route the content belongs to: the tabs keep their panes until it changes. */
  readonly routeKey: string | undefined;
}) {
  if (props.content?.strip) {
    return (
      <InspectorTabs
        open={props.open}
        onClose={props.onClose}
        content={props.content}
        routeKey={props.routeKey}
      />
    );
  }
  return <InspectorFormSheet open={props.open} onClose={props.onClose} content={props.content} />;
}

/**
 * The panes as tabs over the whole window, the strip in their bar. Closing hides them rather than
 * unmounting, so returning to a tab finds it as it was.
 */
function InspectorTabs(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent;
  readonly routeKey: string | undefined;
}) {
  const [mountedRoute, setMountedRoute] = useState<string | undefined | null>(
    props.open ? props.routeKey : null,
  );
  if (props.open && mountedRoute !== props.routeKey) setMountedRoute(props.routeKey);
  // A pane opened from a list goes back to it; a list goes back to the conversation.
  const back = props.content.back;
  const goBack = () => (back ? back.go() : props.onClose());
  const closeOnBack = useEffectEvent(goBack);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android's back button goes back while a tab is open; the hidden window stays mounted, so closing also drops a terminal's keyboard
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
  // It looks pushed, so on iOS a rightward swipe goes back as on a pushed screen: from anywhere over
  // ordinary content, and from the leading edge even over sideways scrollers (diffs, terminal, strip).
  const { width } = useWindowDimensions();
  const swipeX = useSharedValue(0);
  const activePane = props.content.active;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window or pane swiped away comes back in place when it is shown again
  useLayoutEffect(() => {
    if (props.open && activePane) swipeX.set(0);
  }, [props.open, activePane, swipeX]);
  const closeFromSwipe = useEffectEvent(goBack);
  const endSwipe = useEffectEvent((translationX: number, velocityX: number) => {
    const dismiss = translationX > width / 3 || velocityX > 800;
    swipeX.set(
      withTiming(dismiss ? width : 0, { duration: 220 }, (finished) => {
        if (dismiss && finished) runOnJS(closeFromSwipe)();
      }),
    );
  });
  // A hidden window takes no touches, so the gesture needs no other guard.
  const [{ swipeBack, swipeRefs }] = useState(() => {
    const edgeRef: RefObject<GestureType | undefined> = { current: undefined };
    const contentRef: RefObject<GestureType | undefined> = { current: undefined };
    const pan = () =>
      Gesture.Pan()
        .enabled(Platform.OS === "ios")
        .failOffsetY([-16, 16])
        .onUpdate((event) => {
          swipeX.set(Math.max(0, event.translationX));
        })
        .onEnd((event) => {
          runOnJS(endSwipe)(event.translationX, event.velocityX);
        });
    // Any sideways drag claims the touch, so the row under it never opens. It needs more travel
    // than a scroll view, so a sideways scroller wins its own drags.
    const content = pan().activeOffsetX([-20, 20]).withRef(contentRef);
    // At the edge it claims first, before a scroll view can.
    const edge = pan().hitSlop({ left: 0, width: 24 }).activeOffsetX(8).withRef(edgeRef);
    return { swipeBack: Gesture.Race(edge, content), swipeRefs: [edgeRef, contentRef] };
  });
  const swipeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: swipeX.get() }] }));
  const stillStyle = useAnimatedStyle(() => ({ transform: [{ translateX: 0 }] }));
  if (mountedRoute === null || mountedRoute !== props.routeKey) return null;
  // Nothing slides away, so a route opened from a tab can follow at once.
  const close = (then?: () => void) => {
    props.onClose();
    then?.();
  };
  return (
    <GestureDetector gesture={swipeBack}>
      <Animated.View
        className="bg-screen"
        accessibilityElementsHidden={!props.open}
        accessibilityViewIsModal={props.open}
        importantForAccessibility={props.open ? "auto" : "no-hide-descendants"}
        pointerEvents={props.open ? "auto" : "none"}
        // Not `display: "none"`, which destroys the native views: each scroll view would come back at
        // offset zero instead of below the bar, with its first rows under the bar.
        style={[
          StyleSheet.absoluteFill,
          { zIndex: 10, opacity: props.open ? 1 : 0 },
          back ? stillStyle : swipeStyle,
        ]}
      >
        {/* Null while hidden, so panes that stream (Agents, Background work) can unmount. */}
        <InspectorSheetContext value={props.open ? close : null}>
          <RoutedFormSheetContext value={false}>
            <InspectorTabWindowContext value>
              <PaneContext value="inspector">
                <InspectorSwipeBackContext value={swipeRefs}>
                  <InspectorTabPanes
                    content={props.content}
                    // Drawn as the bar's back arrow, so it goes where the swipe goes.
                    onClose={goBack}
                    // Going back slides the pane off the list it came from, not the window off the chat.
                    {...(back ? { activeStyle: swipeStyle } : {})}
                  />
                </InspectorSwipeBackContext>
              </PaneContext>
            </InspectorTabWindowContext>
          </RoutedFormSheetContext>
        </InspectorSheetContext>
      </Animated.View>
    </GestureDetector>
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
