import { Pressable, View, useWindowDimensions } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import type { ThreadSurfaceDockEntries, ThreadSurfaceId } from "./ThreadSurfaceDock";
import {
  DOCK_BUTTON_SIZE,
  DOCK_HEIGHT,
  DOCK_PADDING,
  dockTabWidth,
} from "./thread-surface-dock-metrics";

const ICONS: Record<ThreadSurfaceId, AppSymbolName> = {
  chat: "bubble.left",
  agents: "person.2",
  "side-chats": "bubble.left.and.bubble.right",
  background: "bolt.horizontal.circle",
  links: PullRequestGlyph.pullRequest,
  diffs: "file.diff",
  files: "folder",
  browser: "globe",
  devices: "iphone",
  terminal: "terminal",
};

export interface ThreadSurfaceTabBarProps {
  readonly ids: ReadonlyArray<ThreadSurfaceId>;
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
  readonly labels: Record<ThreadSurfaceId, string>;
}

export function ThreadSurfaceTabBar(props: ThreadSurfaceTabBarProps) {
  const tabWidth = dockTabWidth(props.ids.length, useWindowDimensions().width);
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
                name={ICONS[id]}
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
