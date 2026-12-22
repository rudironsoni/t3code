import type { ComponentType } from "react";
import { View } from "nitro-ui-renderer";

import { useTheme } from "./theme.ts";
import { ClearedEdgesContext, useSafeArea } from "./safeArea.ts";

const SIDES = ["left", "right"] as const;

/**
 * Keeps a screen whose native content cannot pad itself (the review diff) clear of the side safe
 * area, such as the iPhone Duo's system rail. Scrolling screens pad their content instead, so they
 * run under the rail with their scroll indicator at the edge.
 */
export function sideSafe<Props extends object>(Screen: ComponentType<Props>): ComponentType<Props> {
  function SideSafeScreen(props: Props) {
    const insets = useSafeArea("left", "right");
    const theme = useTheme();
    return (
      <View
        layout={{ flex: 1, paddingLeft: insets.left, paddingRight: insets.right }}
        style={{ background: theme.screen }}
      >
        <ClearedEdgesContext.Provider value={SIDES}>
          <Screen {...props} />
        </ClearedEdgesContext.Provider>
      </View>
    );
  }
  return SideSafeScreen;
}
