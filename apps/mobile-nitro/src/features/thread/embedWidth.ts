import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { Platform } from "nitro-ui-core";
import { useRootContext } from "nitro-ui-renderer";

import { useIsSplitExpanded } from "../../navigation/splitView.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { computeThreadContentInsets } from "./embedWidth.logic.ts";

/** The timeline's side padding for full-width rows. */
export const TIMELINE_GUTTER = 16;

/** The screen's content size, following rotation and split view (nitro-ui-navigation's hook). */
export function useScreenSize(): { readonly width: number; readonly height: number } {
  const controller = useRootContext();
  const store = useMemo(() => {
    const last = { size: { width: 0, height: 0 } };
    const read = () => {
      const frame = controller.view.getFrame();
      if (frame.width !== last.size.width || frame.height !== last.size.height) {
        last.size = { width: frame.width, height: frame.height };
      }
      return last.size;
    };
    return {
      getSnapshot: read,
      subscribe: (onChange: () => void) => controller.addOnSizeChangedListener(onChange).remove,
    };
  }, [controller]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

// Phones held sideways are about 390-440 pt tall; iPad landscape starts at 744.
const SHORT_WINDOW_HEIGHT = 500;

/**
 * A phone held landscape, where the composer and its chips must leave room for the chat. Height
 * alone decides: beside an inspector the chat can be narrower than it is tall.
 */
export function useIsShortWindow(): boolean {
  const { height } = useScreenSize();
  return height > 0 && height < SHORT_WINDOW_HEIGHT;
}

/** True for what sits above the composer while its text is being edited. */
export const ComposerFocusedContext = createContext(false);

/**
 * Horizontal insets for the thread timeline and composer: clears asymmetric safe areas (sidebar
 * and Duo vertical rail) and centers the reading column when wider than the max content width.
 */
const SIDE_EDGES = ["left", "right"] as const;
/** Width a thread's in-screen side panel takes at the right, which the chat keeps clear of. */
export const ThreadPanelWidthContext = createContext(0);
const NO_EDGES = [] as const;

export function useThreadContentInsets(): {
  readonly left: number;
  readonly right: number;
  readonly contentWidth: number;
  /** The screen's own right safe area, which `right` includes. */
  readonly safeRight: number;
} {
  const { width, height } = useScreenSize();
  // Android portrait has no horizontal system bars or cutouts; skipping left/right safe area
  // avoids reacting to ScreenAxisTransition's translationX every frame during screen push.
  const readSideInsets = Platform.OS !== "android" || (height > 0 && width > height);
  const insets = useSafeArea(...(readSideInsets ? SIDE_EDGES : NO_EDGES));
  const splitExpanded = useIsSplitExpanded();
  const panelWidth = useContext(ThreadPanelWidthContext);
  const sides = computeThreadContentInsets({
    width: width - panelWidth,
    safeLeft: insets.left,
    safeRight: insets.right,
    splitExpanded,
    isAndroid: Platform.OS === "android",
  });
  return {
    ...sides,
    right: sides.right + panelWidth,
    safeRight: insets.right,
  };
}

/**
 * The width a full-width timeline embed draws at. Web pages size themselves from it, so it is
 * known before layout rather than measured.
 */
export function useTimelineEmbedWidth(): number {
  const { contentWidth } = useThreadContentInsets();
  return Math.max(0, Math.floor(contentWidth - 2 * TIMELINE_GUTTER));
}
