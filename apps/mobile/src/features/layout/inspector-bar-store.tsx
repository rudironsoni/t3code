import { createContext, use, useMemo, useState, type ReactNode } from "react";

/** Closes the inspector from its bar: hides the column, or dismisses the sheet. */
export const InspectorCloseContext = createContext<(() => void) | null>(null);

/** The side panel's tab strip, which takes the place of a pane's title in its bar. */
export const InspectorStripContext = createContext<ReactNode>(null);

/** Inside a phone's tab window, which fills the screen and goes back to the chat from its bar. */
export const InspectorTabWindowContext = createContext(false);

/**
 * Whether the tab window's bar draws a back arrow: only when there is a list or a maximized panel
 * to go back to. The page's strip and its toggle close the panel.
 */
export const InspectorTabBackContext = createContext(true);

const NO_ROUTES: ReadonlyMap<string, object> = new Map();

/** The options a pane's AppBar sets. External so a write re-renders the bar, not the pane. */
function createInspectorBarStore() {
  let snapshot: object | undefined;
  const listeners = new Set<() => void>();
  return {
    set(options: object) {
      snapshot = { ...snapshot, ...options };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
  };
}

export type InspectorBarStore = ReturnType<typeof createInspectorBarStore>;

/** Routes a pane's AppBar options into its own bar instead of the thread route's. */
export function useInspectorBarSlot() {
  const [store] = useState(createInspectorBarStore);
  const slot = useMemo(
    () => ({
      byRoute: NO_ROUTES,
      set: (_routeKey: string, options: object) => store.set(options),
    }),
    [store],
  );
  return { store, slot };
}

/** Where the panel can grow over the page in place, its panes' Maximize does that instead. */
export const InspectorMaximizeContext = createContext<{
  readonly maximized: boolean;
  readonly toggle: () => void;
} | null>(null);

/** A Maximize button's icon, which restores a panel already maximized in place. */
export function useInspectorMaximizeIcon() {
  const maximized = use(InspectorMaximizeContext)?.maximized === true;
  return {
    maximized,
    icon: maximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
  } as const;
}
