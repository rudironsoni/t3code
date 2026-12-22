import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** A window this short, such as a phone on its side, has no room for a bar under the content. */
export const COMPACT_WINDOW_HEIGHT = 500;

/**
 * A pull request screen's tools: `leading` and `trailing` icons around the main action. It takes
 * its own space below the content, so at any text size or scroll position no page button is
 * under it.
 */
export function PullRequestBottomBar(props: {
  readonly leading: ReactNode;
  readonly primary: ReactNode;
  readonly trailing: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      collapsable={false}
      className="flex-row items-center justify-center gap-2 border-t border-border-subtle bg-screen px-4 pt-2 android:bg-header"
      style={{ paddingBottom: Math.max(insets.bottom, 8) }}
    >
      {props.leading}
      {/* The label wraps in the width the icons leave. */}
      <View className="min-w-0 max-w-96 flex-1">{props.primary}</View>
      {props.trailing}
    </View>
  );
}
