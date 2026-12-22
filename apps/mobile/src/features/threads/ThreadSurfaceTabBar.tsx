import { Pressable, View, useWindowDimensions } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import type { ThreadSurfaceDockEntries, ThreadSurfaceId } from "./ThreadSurfaceDock";
import { THREAD_SURFACE_ICONS } from "./thread-surface-icons";
import {
  DOCK_BUTTON_SIZE,
  DOCK_HEIGHT,
  DOCK_PADDING,
  dockTabWidth,
} from "./thread-surface-dock-metrics";

export interface ThreadSurfaceTabBarProps {
  readonly ids: ReadonlyArray<ThreadSurfaceId>;
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
  readonly labels: Record<ThreadSurfaceId, string>;
  /** Width the dock may span; the window's when unknown. */
  readonly availableWidth?: number;
}

export function ThreadSurfaceTabBar(props: ThreadSurfaceTabBarProps) {
  const windowWidth = useWindowDimensions().width;
  const tabWidth = dockTabWidth(props.ids.length, props.availableWidth ?? windowWidth);
  return (
    <GlassSurface style={{ borderRadius: DOCK_HEIGHT / 2 }}>
      <View
        className="flex-row items-center"
        style={{ padding: DOCK_PADDING, height: DOCK_HEIGHT }}
      >
        {props.ids.map((id) => {
          const entry = props.entries[id]!;
          const selected = id === props.active;
          const badge = entry.badge ?? 0;
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={props.labels[id]}
              accessibilityValue={badge > 0 ? { text: String(badge) } : undefined}
              accessibilityState={{ selected, disabled: entry.disabled === true }}
              disabled={entry.disabled}
              onPress={entry.onPress}
              className={
                selected
                  ? "items-center justify-center rounded-full bg-subtle-strong"
                  : "items-center justify-center rounded-full active:bg-subtle"
              }
              style={{
                width: tabWidth,
                height: DOCK_BUTTON_SIZE,
                opacity: entry.disabled ? 0.4 : 1,
              }}
            >
              <SymbolView
                name={THREAD_SURFACE_ICONS[id]}
                size={20}
                tintColorClassName={selected ? "accent-foreground" : "accent-icon"}
                type="monochrome"
              />
              {badge > 0 ? (
                <View
                  pointerEvents="none"
                  className="absolute right-0.5 top-0.5 min-w-4 items-center rounded-full bg-primary px-1"
                >
                  <AppText className="text-2xs font-t3-bold text-primary-foreground">
                    {badge > 99 ? "99+" : badge}
                  </AppText>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </GlassSurface>
  );
}
