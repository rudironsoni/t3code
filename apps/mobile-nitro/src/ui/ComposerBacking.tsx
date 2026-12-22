import { Platform } from "nitro-ui-core";
import { View } from "nitro-ui-renderer";

import { useTheme } from "./theme.ts";

/** Half a one-line pill: the backing starts behind the pill, never above it. */
const PILL_OVERLAP = 24;

/**
 * Fills the strip between a floating composer's pill and the screen's bottom on Android, which has
 * no scroll-edge blur, so cut-off text doesn't show below the pill. `bottom` is the pill's offset.
 */
export function ComposerBacking(props: { readonly bottom: number }) {
  const theme = useTheme();
  if (Platform.OS !== "android") return null;
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{
        position: "absolute",
        left: -12,
        right: -12,
        bottom: -props.bottom,
        height: props.bottom + PILL_OVERLAP,
      }}
      style={{ background: theme.screen }}
    />
  );
}
