import { useGT } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import Animated, {
  cubicBezier,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { BackHandler, View } from "react-native";

import type { WorkspacePaneLayout } from "../../lib/layout";
import { WORKSPACE_PANE_TIMING } from "./workspace-pane-animation";
import { WorkspacePaneDivider } from "./workspace-pane-divider";
import { InspectorBackContext, InspectorMaximizeContext } from "./inspector-bar-store";
import { InspectorTabPanes } from "./inspector-host";
import type { InspectorContent } from "./inspector-panes";

// CSS form of WORKSPACE_PANE_TIMING's Easing.inOut(Easing.cubic).
const PANE_EASING = cubicBezier(0.65, 0, 0.35, 1);

/** Pass layout props to avoid an import cycle with AdaptiveWorkspaceLayout. */
export function WorkspaceInspectorPane(props: {
  readonly renderedInspectorWidth: SharedValue<number>;
  readonly active?: boolean;
  readonly onClose: () => void;
  readonly onClosed?: () => void;
  readonly panes: WorkspacePaneLayout;
  readonly content: InspectorContent | undefined;
  readonly setAuxiliaryPaneWidth: (width: number) => void;
  /** The window's safe-area inset on the column's side; the column draws under it. */
  readonly edgeInset?: number;
  /** Out of the row, where a closing pane would otherwise take part in the columns' wrapping. */
  readonly floating?: boolean;
  /** The width a maximized pane grows to, over the page and the sidebar. */
  readonly maximizedWidth: number;
  /** The window's inset on the far side, which a maximized pane keeps its content clear of. */
  readonly maximizedLeadingInset?: number;
}) {
  const gt = useGT();
  const { panes, setAuxiliaryPaneWidth } = props;
  const inspectorWidth = panes.auxiliaryPaneWidth;
  const edgeInset = props.edgeInset ?? 0;
  const insets = useSafeAreaInsets();
  const inspectorSupported = props.content !== undefined && inspectorWidth !== null;
  const inspectorVisible =
    inspectorSupported && panes.auxiliaryPaneVisible && (props.active ?? true);
  const resizeStartWidth = useRef(0);
  // A pane's Maximize grows the column over the page and the sidebar, which keep their layout, and
  // it stays over them until it has shrunk back into place.
  const [maximized, setMaximized] = useState(false);
  const [overlaid, setOverlaid] = useState(false);
  if (maximized && !inspectorVisible) setMaximized(false);
  if (maximized && !overlaid) setOverlaid(true);
  const grow = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the Reanimated growth when a pane is maximized or restored
  useEffect(() => {
    grow.set(
      withTiming(maximized ? 1 : 0, WORKSPACE_PANE_TIMING, (finished) => {
        if (finished && !maximized) runOnJS(setOverlaid)(false);
      }),
    );
  }, [maximized, grow]);
  // A pane opened from a list in the column goes back to that list, as in the phone's panel. A
  // maximized column is restored first.
  const hasBack = inspectorVisible && (maximized || props.content?.back !== undefined);
  const back = () => (maximized ? setMaximized(false) : props.content?.back?.go());
  const goBack = useEffectEvent(back);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android's back button while the column is maximized or shows a pane opened from a list
  useEffect(() => {
    if (!hasBack) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [hasBack]);
  const [resizing, setResizing] = useState(false);

  const inspectorProgress = useSharedValue(inspectorVisible ? 1 : 0);
  const { renderedInspectorWidth } = props;
  const reduceMotion = useReducedMotion();

  const onClosed = props.onClosed;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated inspector progress and width shared values when visibility or width changes
  useEffect(() => {
    inspectorProgress.set(
      withTiming(inspectorVisible ? 1 : 0, WORKSPACE_PANE_TIMING, (finished) => {
        if (finished === true && !inspectorVisible && onClosed !== undefined) {
          runOnJS(onClosed)();
        }
      }),
    );
    const targetWidth = inspectorVisible ? (inspectorWidth ?? 0) + edgeInset : 0;
    renderedInspectorWidth.set(
      resizing ? targetWidth : withTiming(targetWidth, WORKSPACE_PANE_TIMING),
    );
  }, [
    edgeInset,
    inspectorProgress,
    inspectorVisible,
    inspectorWidth,
    onClosed,
    renderedInspectorWidth,
    resizing,
  ]);

  const { maximizedWidth } = props;
  const inspectorStyle = useAnimatedStyle(
    () => ({
      // Never faded in: a pane that mounts while transparent gets no blur under its bar from UIKit.
      transform: [{ translateX: (1 - inspectorProgress.value) * 24 }],
      width:
        renderedInspectorWidth.value +
        grow.value * Math.max(0, maximizedWidth - renderedInspectorWidth.value),
    }),
    [maximizedWidth],
  );
  const heldSpaceStyle = useAnimatedStyle(() => ({ width: renderedInspectorWidth.value }), []);
  // A hidden or resizing pane takes its width at once; a visible one eases with the column.
  const inspectorContentStyle = {
    width: maximized ? maximizedWidth : (inspectorWidth ?? 0) + edgeInset,
    paddingLeft: maximized ? (props.maximizedLeadingInset ?? 0) : 0,
    paddingRight: edgeInset,
    transitionProperty: "width",
    transitionDuration:
      !inspectorVisible || resizing || reduceMotion ? 0 : WORKSPACE_PANE_TIMING.duration,
    transitionTimingFunction: PANE_EASING,
  } as const;
  const beginResize = () => {
    resizeStartWidth.current = inspectorWidth ?? 0;
    setResizing(true);
  };
  const resizeBy = (delta: number) => {
    setAuxiliaryPaneWidth(resizeStartWidth.current + delta);
  };
  const endResize = () => {
    setResizing(false);
  };

  return (
    <>
      {inspectorVisible && !overlaid ? (
        <WorkspacePaneDivider
          accessibilityLabel={gt`Resize detail pane`}
          currentWidth={inspectorWidth ?? 0}
          resizeDirection={-1}
          onResizeStart={beginResize}
          onResizeBy={resizeBy}
          onResizeEnd={endResize}
        />
      ) : null}
      {/* Holds the column's place in the row, so the page under a maximized pane doesn't reflow. */}
      {overlaid && !props.floating ? (
        <Animated.View className="shrink-0" pointerEvents="none" style={heldSpaceStyle} />
      ) : null}
      {inspectorSupported ? (
        <Animated.View
          className={
            overlaid
              ? "absolute inset-y-0 right-0 shrink-0 overflow-hidden bg-screen"
              : "shrink-0 overflow-hidden"
          }
          accessibilityElementsHidden={!inspectorVisible}
          collapsable={false}
          importantForAccessibility={inspectorVisible ? "auto" : "no-hide-descendants"}
          pointerEvents={inspectorVisible ? "auto" : "none"}
          style={[
            props.floating ? { position: "absolute", top: 0, bottom: 0, right: 0 } : null,
            inspectorStyle,
          ]}
        >
          <Animated.View className="flex-1" style={inspectorContentStyle}>
            {/* Its own padding keeps it off the edge; panes must not inset for either side again. */}
            <SafeAreaInsetsContext
              value={edgeInset > 0 ? { ...insets, left: 0, right: 0 } : insets}
            >
              {/* The panes fill absolutely, so they need a box inside the edge padding. */}
              <View className="flex-1">
                <InspectorMaximizeContext
                  value={{ maximized, toggle: () => setMaximized((current) => !current) }}
                >
                  <InspectorBackContext value={hasBack ? back : null}>
                    <InspectorTabPanes content={props.content} onClose={props.onClose} />
                  </InspectorBackContext>
                </InspectorMaximizeContext>
              </View>
            </SafeAreaInsetsContext>
          </Animated.View>
        </Animated.View>
      ) : null}
    </>
  );
}
