import { createContext, useContext } from "react";

/** Bar buttons for a screen shown in a thread's side panel, which has no stack of its own. */
export interface PaneControls {
  /** Null on the pane's first screen. */
  readonly onBack: (() => void) | null;
  readonly onMaximize: () => void;
}

export const PaneControlsContext = createContext<PaneControls | null>(null);

/** Null for a screen with a page of its own. */
export function usePaneControls(): PaneControls | null {
  return useContext(PaneControlsContext);
}
