import { useGT } from "gt-react-native";
import { createContext, use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { KeyboardController } from "react-native-keyboard-controller";
import {
  useAnimatedReaction,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { RenderErrorBoundary, RenderFailureView } from "../../components/RenderErrorBoundary";
import { PaneContext } from "../../components/ui/Pane";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
  WorkspacePaneStateContext,
} from "./adaptive-workspace-context";
import { dragSidePanel, SidePanel, SidePanelContext } from "./side-panel";
import { useSidebarToggle } from "./useSidebarToggle";
import { useWorkspaceBackNavigation } from "./workspace/useAndroidWorkspaceNavigation";
import { useSidebarThreadSearch } from "./workspace/useSidebarThreadSearch";
import { WorkspaceTabDock } from "./workspace/WorkspaceTabDock";
import { WorkspaceThreadSidebar } from "./workspace/WorkspaceThreadSidebar";
import { WORKSPACE_PANE_TIMING } from "./workspace-pane-animation";

interface ThreadListState {
  readonly pathname: string;
  /** "pulled" while a finger drags it open; "closing" until it has slid out of view. */
  readonly phase: "pulled" | "open" | "closing" | "closed";
  /** The page changed under the open list, so nothing has closed its keyboard yet. */
  readonly left?: boolean;
}

/** An upright phone's thread list behind the page. `available`: this page can slide aside for it. */
export function useThreadListPanel(input: {
  readonly slides: boolean;
  readonly available: boolean;
  readonly pathname: string;
  readonly onOpen: () => void;
}) {
  const { slides, available, pathname } = input;
  // Null until it first opens, and again on a page without it: the list mounts only when used.
  const [list, setList] = useState<ThreadListState | null>(null);
  if (list !== null) {
    if (!slides || (!available && list.phase === "closed")) setList(null);
    else if (list.pathname !== pathname) {
      setList(
        list.phase === "open"
          ? { pathname, phase: "closing", left: true }
          : { pathname, phase: list.phase },
      );
    }
  }
  const pull = useSharedValue<number | null>(null);
  const open = () => {
    if (!available) return;
    input.onOpen();
    setList({ pathname, phase: "open" });
  };
  return {
    slides,
    available,
    list,
    pull,
    open,
    close: () => {
      if (list?.phase !== "open") return false;
      void KeyboardController.dismiss();
      setList({ pathname, phase: "closing" });
      return true;
    },
    startPull: () => {
      if (available) setList({ pathname, phase: "pulled" });
    },
    endPull: (opens: boolean) => {
      if (opens && available) open();
      else
        setList((current) =>
          current?.phase === "pulled" ? { ...current, phase: "closing" } : current,
        );
    },
    finishClosing: () =>
      setList((current) =>
        current?.phase === "closing" ? { ...current, phase: "closed" } : current,
      ),
  };
}

type ThreadListPanelControls = ReturnType<typeof useThreadListPanel>;

const ThreadListPullContext = createContext<{
  readonly pull: SharedValue<number | null>;
  readonly start: () => void;
  readonly end: (opens: boolean) => void;
} | null>(null);

/** The workspace, which slides aside for the thread list. Always rendered: rotating keeps the page. */
export function ThreadListPanel(props: {
  readonly controls: ThreadListPanelControls;
  /** Android's list: its Home route, drawn as the sidebar. */
  readonly sidebar?: ReactNode;
  readonly dock: boolean;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { controls } = props;
  const { list, pull } = controls;
  return (
    <ThreadListPullContext value={{ pull, start: controls.startPull, end: controls.endPull }}>
      <SidePanel
        side="left"
        open={list?.phase === "open"}
        onClose={controls.close}
        closeLabel={gt`Hide sidebar`}
        panel={
          controls.slides && (controls.available || list !== null) ? (
            <ThreadListPanelContent {...props} />
          ) : null
        }
      >
        {props.children}
      </SidePanel>
    </ThreadListPullContext>
  );
}

function ThreadListPanelContent(props: {
  readonly controls: ThreadListPanelControls;
  readonly sidebar?: ReactNode;
  readonly dock: boolean;
}) {
  const gt = useGT();
  const drag = use(SidePanelContext)!;
  const { openWorkspaceTab } = useAdaptiveWorkspaceLayout();
  const paneState = useWorkspacePaneState();
  const { list, pull, close } = props.controls;
  const visible = list !== null && list.phase !== "closed";
  // The state itself, which is new each time a pull is let go, even during an earlier close.
  const closing = list?.phase === "closing" ? list : null;
  const shut = closing !== null || list?.phase === "closed";
  const search = useSidebarThreadSearch();
  // The page's own swipe can't reach the slide, which only the panel's content is given.
  useAnimatedReaction(
    () => pull.get(),
    (distance) => {
      if (distance !== null) dragSidePanel(drag, (drag.width - distance) * drag.direction);
    },
  );
  const { progress } = drag;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- slides a list let go half open shut, and closes a search keyboard the new page would sit under
  useEffect(() => {
    if (closing === null) return;
    if (closing.left) void KeyboardController.dismiss();
    progress.set(withTiming(0, WORKSPACE_PANE_TIMING));
  }, [closing, progress]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window that gains columns drops the panel at once, and the page must not slide back from it
  useEffect(() => () => progress.set(0), [progress]);
  const finishClosing = useEffectEvent(() => {
    // An iPhone searches with Home's query, which would stay filtered.
    if (Platform.OS === "ios") search.setQuery("");
    props.controls.finishClosing();
  });
  const closed = () => finishClosing();
  useAnimatedReaction(
    () => (shut && pull.get() === null ? progress.get() : null),
    (at) => {
      if (at === 0 && closing !== null) scheduleOnRN(closed);
      // A finger already on the strip when the list closed can still drag it open.
      else if (at === 1) progress.set(withTiming(0, WORKSPACE_PANE_TIMING));
    },
  );
  return (
    <View className="flex-1 bg-drawer" onAccessibilityEscape={close}>
      {list === null ? null : (
        <WorkspacePaneStateContext
          value={{ ...paneState, panes: { ...paneState.panes, primarySidebarVisible: visible } }}
        >
          <View className="flex-1">
            <PaneContext value="sidebar">
              <RenderErrorBoundary
                renderFallback={(fallback) => (
                  <RenderFailureView
                    {...fallback}
                    title={gt`The sidebar couldn't be displayed`}
                    exit={{
                      label: gt`Open settings`,
                      onPress: () => openWorkspaceTab("settings"),
                    }}
                  />
                )}
              >
                {props.sidebar ?? <WorkspaceThreadSidebar />}
              </RenderErrorBoundary>
            </PaneContext>
            {props.dock ? <WorkspaceTabDock placement="column" /> : null}
          </View>
        </WorkspacePaneStateContext>
      )}
    </View>
  );
}

function threadListGesture(input: {
  readonly canPull: boolean;
  readonly canReveal: boolean;
  readonly onReveal: () => void;
  readonly pull: SharedValue<number | null> | undefined;
  readonly width: number;
  readonly onStart: () => void;
  readonly onEnd: (opens: boolean) => void;
}) {
  const { pull, width, onStart, onEnd, onReveal } = input;
  const swipe = Gesture.Pan()
    .enabled(input.canPull)
    .maxPointers(1)
    .hitSlop({ left: 0, width: 24 })
    .activeOffsetX(8)
    .failOffsetY([-16, 16])
    .onStart(() => {
      pull?.set(0);
      scheduleOnRN(onStart);
    })
    .onUpdate((event) => {
      pull?.set(Math.max(0, event.translationX));
    })
    .onEnd((event, finished) => {
      pull?.set(null);
      const opens =
        event.velocityX > 800 || (event.translationX > width / 3 && event.velocityX > -800);
      scheduleOnRN(onEnd, finished && opens);
    });
  return Gesture.Race(swipe, sidebarReveal(input.canReveal, onReveal, 44));
}

function sidebarReveal(enabled: boolean, onReveal: () => void, width: number) {
  return Gesture.Pan()
    .enabled(enabled)
    .maxPointers(1)
    .hitSlop({ right: 0, width })
    .activeOffsetX(-12)
    .failOffsetY([-16, 16])
    .onEnd((event, finished) => {
      if (!finished || -event.translationX <= Math.abs(event.translationY)) return;
      if (event.velocityX < -800 || (event.translationX < -60 && event.velocityX < 800)) {
        scheduleOnRN(onReveal);
      }
    });
}

// In landscape the chat ends before the iPhone's safe-area margin, outside its gesture detector.
export function SidebarSwipeMargin(props: { readonly width: number }) {
  const { revealPrimarySidebar } = useAdaptiveWorkspaceLayout();
  return (
    <GestureDetector gesture={sidebarReveal(true, revealPrimarySidebar, props.width)}>
      <View className="absolute inset-y-0 right-0" style={{ width: props.width }} />
    </GestureDetector>
  );
}

/**
 * The iPhone's left-edge pull replaces UIKit's swipe back when the sidebar button replaces Back.
 * A swipe from the opposite edge can also reveal a hidden sidebar in a split layout.
 */
export function ThreadListSwipe(props: { readonly children: ReactNode }) {
  const { threadListSlides, revealPrimarySidebar } = useAdaptiveWorkspaceLayout();
  const { panes, inspectorSheetOpen } = useWorkspacePaneState();
  const toggle = useSidebarToggle(true);
  const goBack = useWorkspaceBackNavigation();
  const { width } = useWindowDimensions();
  const controls = use(ThreadListPullContext);
  const canPull =
    Platform.OS === "ios" && controls !== null && threadListSlides === true && toggle !== null;
  const start = () => controls?.start();
  const end = (opens: boolean) => controls?.end(opens);
  const cancel = useEffectEvent(() => {
    if (controls === null || controls.pull.get() === null) return;
    controls.pull.set(null);
    end(false);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a page removed under the finger never reports the end of its drag
  useEffect(() => () => cancel(), []);
  const gesture = threadListGesture({
    canPull,
    canReveal: toggle?.visible === false && !inspectorSheetOpen && !panes.auxiliaryPaneVisible,
    onReveal: revealPrimarySidebar,
    pull: controls?.pull,
    width,
    onStart: start,
    onEnd: end,
  });
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        className="flex-1"
        onAccessibilityEscape={canPull ? goBack : undefined}
      >
        {props.children}
      </View>
    </GestureDetector>
  );
}
