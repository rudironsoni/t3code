import { createContext, use, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import {
  KeyboardContext,
  KeyboardController,
  useGenericKeyboardHandler,
  useKeyboardContext,
  useKeyboardState,
  type KeyboardAnimationContext,
  type NativeEvent,
} from "react-native-keyboard-controller";
import Animated, {
  measure,
  useAnimatedReaction,
  useAnimatedRef,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { isDuoDevice } from "../../lib/device-type";
import { useDeviceType } from "../../native/native-layout-metrics";
import {
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/adaptive-workspace-context";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";

type KeyboardEvent = NativeEvent & { readonly eventName: string };
type KeyboardListener = {
  readonly id: number;
  readonly worklet: (event: KeyboardEvent) => void;
};

const ChatOwnsKeyboardContext = createContext(true);
let nextListenerId = 0;
const takeListenerId = () => nextListenerId++;

/** The keyboard's height, or 0 while it types into the sidebar beside the chat. */
export function useChatKeyboardHeight() {
  const ownsKeyboard = use(ChatOwnsKeyboardContext);
  const height = useKeyboardState((state) => state.height);
  return ownsKeyboard ? height : 0;
}

/**
 * A landscape iPhone or an iPad shows the thread list beside the chat, and both share one keyboard. Inside
 * this scope the keyboard counts as closed while it types into the list's search, so the composer
 * and the feed stay put and the keyboard may cover them. The Duo has its own check.
 */
export function ChatKeyboardScope(props: { readonly children: ReactNode }) {
  const sharesKeyboard = !isDuoDevice(useDeviceType()) && Platform.OS === "ios";
  return sharesKeyboard ? (
    <SharedKeyboardScope>{props.children}</SharedKeyboardScope>
  ) : (
    props.children
  );
}

function SharedKeyboardScope(props: { readonly children: ReactNode }) {
  const keyboard = useKeyboardContext();
  const { layout: focusedInput } = keyboard;
  const { height: windowHeight, progress: windowProgress } = keyboard.reanimated;
  const { layout } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const pad = useDeviceType() === "pad";
  // The iPad's search opens from a button, and UIKit replaces its field while it expands, so the
  // measured frame can stay wrong for as long as the field has focus. Its own focus events decide.
  const searching =
    useWorkspaceTabsSelector(
      (state) => pad && state.tabs[state.selectedTab].searchMode === "active",
    ) === true;
  const sidebarSearching = useSharedValue(searching);
  const columnRef = useAnimatedRef<Animated.View>();
  // A thread opened from the sidebar's results mounts with the keyboard already up.
  const [initial] = useState(() => {
    if (!KeyboardController.isVisible()) return { owns: true, height: 0, progress: 0 };
    if (layout.usesSplitView && panes.primarySidebarVisible)
      return { owns: false, height: 0, progress: 0 };
    return {
      owns: true,
      height: windowHeight.get(),
      progress: windowProgress.get(),
    };
  });
  const [ownsKeyboard, setOwnsKeyboard] = useState(initial.owns);
  const sidebarHidden = layout.usesSplitView && !panes.primarySidebarVisible;
  // Only as the sidebar hides: UIKit's edge swipe brings it back without `panes` hearing of it.
  const closeSearchKeyboard = useEffectEvent(() => {
    if (!ownsKeyboard) void KeyboardController.dismiss();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the native keyboard of a search whose sidebar was hidden, which would cover the composer
  useEffect(() => {
    if (sidebarHidden) closeSearchKeyboard();
  }, [sidebarHidden]);
  const owns = useSharedValue(initial.owns);
  const height = useSharedValue(initial.height);
  const progress = useSharedValue(initial.progress);
  // `height` jumps to where the keyboard is going; this is the last height the listeners reached.
  const reached = useSharedValue(initial.height);
  const listeners = useSharedValue<readonly KeyboardListener[]>([]);

  const setOwner = (next: boolean) => {
    "worklet";
    if (owns.get() === next) return;
    owns.set(next);
    scheduleOnRN(setOwnsKeyboard, next);
  };
  // Decided by position, so every field in the chat's column counts, wherever it is rendered.
  // Blurring reports no field; the last owner then keeps the keyboard until it has closed.
  const findOwner = () => {
    "worklet";
    const field = focusedInput.get();
    // React Native tags its own fields; the native search field has no tag.
    if (field && field.target <= 0 && sidebarSearching.get()) {
      setOwner(false);
      return;
    }
    const input = field?.layout;
    const column = input ? measure(columnRef) : null;
    // Until those events arrive, the left edge is the part an expanding field gets right.
    if (input && column) setOwner(input.absoluteX + (pad ? 0 : input.width) > column.pageX + 1);
  };
  const send = (event: KeyboardEvent) => {
    "worklet";
    if (!event.eventName.endsWith("Start")) reached.set(-event.height);
    for (const listener of listeners.get()) listener.worklet(event);
  };
  // Focus can cross columns without the keyboard moving, so the chat gets the events it would have.
  const moveTo = (nextHeight: number, nextProgress: number) => {
    "worklet";
    // The search can take over while the composer's keyboard is still closing.
    if (height.get() === nextHeight && (owns.get() || reached.get() === nextHeight)) return;
    height.set(nextHeight);
    progress.set(nextProgress);
    const event = { height: -nextHeight, progress: nextProgress, duration: 0, target: -1 };
    send({ ...event, eventName: "onKeyboardMoveStart" });
    send({ ...event, eventName: "onKeyboardMoveEnd" });
  };
  const follow = (event: NativeEvent) => {
    "worklet";
    height.set(-event.height);
    progress.set(event.progress);
    send(event as KeyboardEvent);
  };

  useGenericKeyboardHandler({
    // UIKit animates what this event changes along with the keyboard.
    onStart: (event) => {
      "worklet";
      findOwner();
      if (owns.get()) {
        follow(event);
        return;
      }
      moveTo(0, 0);
      if (event.height > 0) return;
      // A feed mounted under the search starts from the window's keyboard, so it hears the close
      // too. As the end of an interactive dismissal, it only removes the inset and never scrolls.
      send({ ...event, eventName: "onKeyboardMoveInteractive" });
      send(event as KeyboardEvent);
    },
    onMove: (event) => {
      "worklet";
      if (owns.get()) send(event as KeyboardEvent);
    },
    onInteractive: (event) => {
      "worklet";
      if (owns.get()) follow(event);
    },
    onEnd: (event) => {
      "worklet";
      if (owns.get() || event.height === 0) send(event as KeyboardEvent);
      if (event.height === 0) setOwner(true);
    },
  });
  const settle = () => {
    "worklet";
    findOwner();
    if (owns.get()) moveTo(windowHeight.get(), windowProgress.get());
    else moveTo(0, 0);
  };
  useAnimatedReaction(
    () => focusedInput.get(),
    () => {
      // A keyboard event for the same focus change arrives first and wins.
      requestAnimationFrame(settle);
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the native search's focus to the UI thread, which moves the chat
  useEffect(() => {
    scheduleOnUI(() => {
      "worklet";
      if (sidebarSearching.get() === searching) return;
      sidebarSearching.set(searching);
      settle();
    });
  }, [searching, settle, sidebarSearching]);

  const setKeyboardHandlers: KeyboardAnimationContext["setKeyboardHandlers"] = (handler) => {
    // The provider reaches into Reanimated's handler the same way to register it.
    const { worklet } = (
      handler as unknown as { workletEventHandler: Pick<KeyboardListener, "worklet"> }
    ).workletEventHandler;
    const id = takeListenerId();
    scheduleOnUI(() => {
      "worklet";
      listeners.set([...listeners.get(), { id, worklet }]);
      // A new feed starts from a keyboard height that can be the search's, or already closed. Only
      // the end event: a start would also scroll a feed that has not been laid out yet.
      if (height.get() === 0) {
        const closed = { height: 0, progress: 0, duration: 0, target: -1 };
        worklet({ ...closed, eventName: "onKeyboardMoveEnd" });
      }
    });
    return () =>
      scheduleOnUI(() => {
        "worklet";
        listeners.set(listeners.get().filter((listener) => listener.id !== id));
      });
  };

  return (
    <KeyboardContext value={{ ...keyboard, reanimated: { height, progress }, setKeyboardHandlers }}>
      <ChatOwnsKeyboardContext value={ownsKeyboard}>
        <Animated.View ref={columnRef} collapsable={false} style={{ flex: 1 }}>
          {props.children}
        </Animated.View>
      </ChatOwnsKeyboardContext>
    </KeyboardContext>
  );
}
