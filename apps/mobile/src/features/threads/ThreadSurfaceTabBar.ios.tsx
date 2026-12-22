import { requireNativeView } from "expo";
import { useWindowDimensions, type NativeSyntheticEvent, type ViewProps } from "react-native";

import { useControlTheme } from "../../components/ui/useControlTheme";
import type { ThreadSurfaceId } from "./ThreadSurfaceDock";
import type { ThreadSurfaceTabBarProps } from "./ThreadSurfaceTabBar";
import { DOCK_HEIGHT, DOCK_PADDING, dockTabWidth } from "./thread-surface-dock-metrics";

interface NativeSurfaceTab {
  readonly id: ThreadSurfaceId;
  readonly symbol?: string;
  readonly asset?: string;
  readonly label: string;
  readonly badge?: number;
  readonly disabled?: boolean;
}

const NativeSurfaceTabBar = requireNativeView<
  ViewProps & {
    items: ReadonlyArray<NativeSurfaceTab>;
    selectedTab: string;
    momentaryTabs: ReadonlyArray<ThreadSurfaceId>;
    selectedColor: string;
    appearance: string;
    onSelectTab: (event: NativeSyntheticEvent<{ id: string }>) => void;
  }
>("T3NativeControls", "SurfaceTabBar");

const ICONS: Record<ThreadSurfaceId, Pick<NativeSurfaceTab, "symbol" | "asset">> = {
  chat: { symbol: "bubble.left" },
  agents: { symbol: "person.2" },
  "side-chats": { symbol: "bubble.left.and.bubble.right" },
  background: { symbol: "bolt.horizontal.circle" },
  links: { asset: "pull-request" },
  diffs: { symbol: "plus.forwardslash.minus" },
  files: { symbol: "folder" },
  browser: { symbol: "globe" },
  devices: { symbol: "iphone" },
  terminal: { symbol: "terminal" },
};

const MOMENTARY_TABS: ReadonlyArray<ThreadSurfaceId> = ["browser", "devices", "terminal"];

/** The system tab bar, so the dock slides and refracts like the workspace tabs. */
export function ThreadSurfaceTabBar(props: ThreadSurfaceTabBarProps) {
  const { colors, colorScheme } = useControlTheme();
  const windowWidth = useWindowDimensions().width;
  const tabWidth = dockTabWidth(props.ids.length, props.availableWidth ?? windowWidth);
  return (
    <NativeSurfaceTabBar
      // UIKit loses accessible names when updating nil-titled items in place.
      key={props.ids.join(":")}
      items={props.ids.map((id) => ({
        id,
        ...ICONS[id],
        label: props.labels[id],
        badge: props.entries[id]?.badge,
        disabled: props.entries[id]?.disabled,
      }))}
      selectedTab={props.active}
      momentaryTabs={MOMENTARY_TABS}
      selectedColor={colors["--color-primary"]}
      appearance={colorScheme}
      onSelectTab={({ nativeEvent }) => {
        const entry = props.entries[nativeEvent.id as ThreadSurfaceId];
        if (entry && !entry.disabled) entry.onPress();
      }}
      style={{ width: props.ids.length * tabWidth + DOCK_PADDING * 2, height: DOCK_HEIGHT }}
    />
  );
}
