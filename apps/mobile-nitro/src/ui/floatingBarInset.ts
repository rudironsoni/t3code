import { createContext, useContext } from "react";

/** Room a scroller keeps under its last rows, past the safe area, for a bar floating over them. */
export const FloatingBarInsetContext = createContext(0);

export function useFloatingBarInset() {
  return useContext(FloatingBarInsetContext);
}
