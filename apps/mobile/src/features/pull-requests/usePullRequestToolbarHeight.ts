import { useState } from "react";
import { Platform } from "react-native";

import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";

/** A window this short, such as a phone on its side, has no room for a bar over the content. */
export const COMPACT_WINDOW_HEIGHT = 500;

export const pullRequestToolbarGap = (bottomInset: number) => bottomInset + 16;

export function usePullRequestToolbarHeight(bottomInset: number) {
  const { buttonSize } = useAndroidControlSizing();
  return useState(() =>
    Platform.OS === "android" ? pullRequestToolbarGap(bottomInset) + buttonSize + 24 : 0,
  );
}
