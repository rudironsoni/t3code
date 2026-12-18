import { Platform } from "react-native";

export const DOCK_BUTTON_SIZE = 44;
export const DOCK_PADDING = 4;
export const DOCK_HEIGHT = DOCK_BUTTON_SIZE + DOCK_PADDING * 2;

/**
 * Where the dock's frame ends, from the composer's resting bottom inset. On iOS its glass lines up
 * with the home screen's system tab bar, which sits inside the bottom safe area, about 26 pt lower,
 * and never closer than 8 pt to the edge (Home-button iPhones).
 */
export function threadSurfaceDockBottom(composerBottomInset: number) {
  return Platform.OS === "ios" ? Math.max(composerBottomInset - 26, 8) : composerBottomInset;
}
