import { createContext, type RefObject } from "react";
import type { GestureType } from "react-native-gesture-handler";

/** The swipes that leave the inspector, for a pane whose own swipe back must go first. */
export const InspectorSwipeBackContext = createContext<
  ReadonlyArray<RefObject<GestureType | undefined>>
>([]);
