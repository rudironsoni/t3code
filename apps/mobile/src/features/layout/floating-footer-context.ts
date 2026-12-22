import { createContext } from "react";

/**
 * Height of the floating footer (the thread dock) iOS panes scroll under, from the screen's bottom
 * edge; 0 without one. The footer owns the bottom edge, so it is the panes' bottom inset.
 */
export const FloatingFooterContext = createContext(0);
