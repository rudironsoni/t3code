import { createContext, useEffect, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { WORKSPACE_PANE_TIMING } from "./workspace-pane-animation";

export type SidePanelSide = "left" | "right";

const PORTRAIT_PANEL_FRACTION = 0.84;
const LANDSCAPE_PANEL_FRACTION = 0.5;
const PAGE_CORNER_RADIUS = 24;
const PAGE_DIM_OPACITY = 0.25;

/** What a gesture inside the panel needs to drag it shut, as the page's strip does. */
export interface SidePanelDrag {
  readonly progress: SharedValue<number>;
  readonly width: number;
  /** The sign of a horizontal drag that closes the panel. */
  readonly direction: 1 | -1;
  /** Beside the page (landscape) rather than over it: what the panel opens shows beside it. */
  readonly beside: boolean;
}

export const SidePanelContext = createContext<SidePanelDrag | null>(null);

export function dragSidePanel(panel: SidePanelDrag, translation: number) {
  "worklet";
  const closed = Math.max(0, translation * panel.direction);
  panel.progress.set(Math.max(0, Math.min(1, 1 - closed / panel.width)));
}

/** Settles a drag: shut past a third of the panel or on a fling, otherwise open again. */
export function releaseSidePanel(
  panel: SidePanelDrag,
  translation: number,
  velocity: number,
  onClosed: () => void,
) {
  "worklet";
  const close = translation * panel.direction > panel.width / 3 || velocity * panel.direction > 800;
  panel.progress.set(
    withTiming(close ? 0 : 1, WORKSPACE_PANE_TIMING, (finished) => {
      if (close && finished) runOnJS(onClosed)();
    }),
  );
}

function stripPan(drag: SidePanelDrag, onClose: () => void) {
  return Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-16, 16])
    .onUpdate((event) => dragSidePanel(drag, event.translationX))
    .onEnd((event) => releaseSidePanel(drag, event.translationX, event.velocityX, onClose));
}

/**
 * A page with a panel at one side. In portrait the page slides aside, dimmed and rounded, and the
 * strip of it left in view closes the panel by a tap or a drag. In landscape the panel slides in
 * beside the page, which narrows once the panel is there, so what the panel opens stays in view.
 * A maximized panel grows over the whole window. The panel stays mounted while closed.
 */
export function SidePanel(props: {
  readonly side: SidePanelSide;
  readonly open: boolean;
  readonly maximized?: boolean;
  readonly onClose: () => void;
  /** The strip's label for screen readers. */
  readonly closeLabel: string;
  readonly panel: ReactNode;
  readonly children: ReactNode;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const beside = windowWidth > windowHeight;
  const width = Math.round(
    windowWidth * (beside ? LANDSCAPE_PANEL_FRACTION : PORTRAIT_PANEL_FRACTION),
  );
  const direction = props.side === "right" ? 1 : -1;
  const progress = useSharedValue(props.open ? 1 : 0);
  const grow = useSharedValue(props.maximized ? 1 : 0);
  // Beside the panel the page narrows only once the panel covers the change, and widens before the
  // panel uncovers it, so it reflows once each way and never mid-slide.
  const [narrow, setNarrow] = useState(props.open);
  if (!props.open && narrow) setNarrow(false);
  const { open, onClose } = props;
  // UIKit measures a page opened while its strip is aside as if that part were off screen, and a
  // transform's end doesn't make it measure again, so its scroll bar would stay in the middle of the
  // page. Moving the page by a hair for one frame does.
  const [returned, setReturned] = useState(false);
  useAnimatedReaction(
    () => progress.get() === 0,
    (home, wasHome) => {
      if (home && wasHome === false) runOnJS(setReturned)(true);
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the page back a frame after UIKit was made to measure it
  useEffect(() => {
    if (!returned) return;
    const frame = requestAnimationFrame(() => setReturned(false));
    return () => cancelAnimationFrame(frame);
  }, [returned]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the Reanimated slide when the panel opens or closes
  useEffect(() => {
    // The keyboard would stay over the panel the page slid away under it.
    if (open && !beside) Keyboard.dismiss();
    progress.set(
      withTiming(open ? 1 : 0, WORKSPACE_PANE_TIMING, (finished) => {
        if (open && finished) runOnJS(setNarrow)(true);
      }),
    );
  }, [open, beside, progress]);
  const maximized = props.maximized === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives the Reanimated growth when the panel is maximized or restored
  useEffect(() => {
    grow.set(withTiming(maximized ? 1 : 0, WORKSPACE_PANE_TIMING));
  }, [maximized, grow]);

  const drag: SidePanelDrag = { progress, width, direction, beside };
  const stripDrag = stripPan(drag, onClose);

  const pageStyle = useAnimatedStyle(() => {
    const radius = beside ? 0 : progress.get() * PAGE_CORNER_RADIUS;
    const panelWidth = width + grow.get() * (windowWidth - width);
    return {
      transform: [{ translateX: beside ? 0 : -direction * progress.get() * panelWidth }],
      ...(direction === 1
        ? { borderTopRightRadius: radius, borderBottomRightRadius: radius }
        : { borderTopLeftRadius: radius, borderBottomLeftRadius: radius }),
    };
  });
  const dimStyle = useAnimatedStyle(() => ({ opacity: progress.get() * PAGE_DIM_OPACITY }));
  const panelStyle = useAnimatedStyle(() => {
    const panelWidth = width + grow.get() * (windowWidth - width);
    return {
      width: panelWidth,
      transform: [{ translateX: direction * (1 - progress.get()) * panelWidth }],
    };
  });

  const over = props.panel !== null && !beside;
  const coversPage = open && over;
  return (
    <View className="flex-1 bg-screen">
      <Animated.View
        collapsable={false}
        style={[
          { flex: 1 },
          returned ? { top: StyleSheet.hairlineWidth } : null,
          beside && narrow
            ? {
                width: windowWidth - width,
                alignSelf: direction === 1 ? "flex-start" : "flex-end",
              }
            : null,
          over ? { overflow: "hidden" } : null,
          pageStyle,
        ]}
      >
        <View
          className="flex-1"
          accessibilityElementsHidden={coversPage}
          importantForAccessibility={coversPage ? "no-hide-descendants" : "auto"}
        >
          {props.children}
        </View>
        {over ? (
          <GestureDetector gesture={stripDrag}>
            <Animated.View
              pointerEvents={coversPage ? "auto" : "none"}
              style={[StyleSheet.absoluteFill, { backgroundColor: "black" }, dimStyle]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={props.closeLabel}
                style={StyleSheet.absoluteFill}
                onPress={onClose}
              />
            </Animated.View>
          </GestureDetector>
        ) : null}
      </Animated.View>
      {props.panel === null ? null : (
        <Animated.View
          collapsable={false}
          className={
            beside
              ? direction === 1
                ? "border-l border-border"
                : "border-r border-border"
              : undefined
          }
          // Not modal: the page under it is hidden from screen readers already, and the strip's
          // close button beside it must stay reachable.
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? "auto" : "no-hide-descendants"}
          pointerEvents={open ? "auto" : "none"}
          style={[
            { position: "absolute", top: 0, bottom: 0 },
            direction === 1 ? { right: 0 } : { left: 0 },
            panelStyle,
          ]}
        >
          <SidePanelContext value={drag}>{props.panel}</SidePanelContext>
        </Animated.View>
      )}
    </View>
  );
}
