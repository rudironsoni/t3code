import { createContext } from "react";

/** iOS panes scroll under a floating footer (the thread dock), which owns the bottom edge. */
export const FloatingFooterContext = createContext(false);
