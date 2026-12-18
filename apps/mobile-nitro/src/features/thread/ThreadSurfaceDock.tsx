import { Text, View } from "nitro-ui-renderer";

import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

export type ThreadSurfaceId =
  | "chat"
  | "agents"
  | "links"
  | "diffs"
  | "files"
  | "browser"
  | "devices"
  | "terminal";

/** A surface the dock offers; `undefined` leaves it out where it cannot apply. */
export interface ThreadSurfaceDockEntry {
  readonly badge?: number;
  readonly onPress: () => void;
}

export type ThreadSurfaceDockEntries = Partial<Record<ThreadSurfaceId, ThreadSurfaceDockEntry>>;

const BUTTON_SIZE = 44;
const DOCK_PADDING = 4;
const DOCK_HEIGHT = BUTTON_SIZE + DOCK_PADDING * 2;
/** Room a tab keeps clear above the bottom safe area for the dock floating over it. */
export const THREAD_SURFACE_DOCK_SPACE = DOCK_HEIGHT + 16;

const SURFACES: ReadonlyArray<readonly [ThreadSurfaceId, string]> = [
  ["chat", "bubble.left"],
  ["agents", "person.2"],
  ["links", "arrow.triangle.pull"],
  ["diffs", "plus.forwardslash.minus"],
  ["files", "folder"],
  ["browser", "globe"],
  ["devices", "iphone"],
  ["terminal", "terminal"],
];

/** apps/mobile's ThreadSurfaceDock: the thread's surfaces as one row of tabs. */
export function ThreadSurfaceDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
}) {
  const theme = useTheme();
  return (
    <View layout={{ alignItems: "center" }}>
      <GlassSurface
        cornerRadius={DOCK_HEIGHT / 2}
        layout={{ flexDirection: "row", padding: DOCK_PADDING, height: DOCK_HEIGHT }}
      >
        {SURFACES.map(([id, icon]) => {
          const entry = props.entries[id];
          if (entry === undefined) return null;
          const selected = id === props.active;
          const badge = entry.badge ?? 0;
          return (
            <Pressable
              key={id}
              onPress={entry.onPress}
              layout={{
                width: BUTTON_SIZE,
                height: BUTTON_SIZE,
                alignItems: "center",
                justifyContent: "center",
              }}
              style={{
                cornerRadius: BUTTON_SIZE / 2,
                ...(selected ? { background: theme.subtleStrong } : {}),
              }}
            >
              <Icon name={icon} size={20} color={selected ? theme.foreground : theme.icon} />
              {badge > 0 ? (
                <View
                  layout={{
                    position: "absolute",
                    top: 2,
                    right: 2,
                    minWidth: 16,
                    height: 16,
                    paddingLeft: 4,
                    paddingRight: 4,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  style={{ background: theme.primary, cornerRadius: 8 }}
                >
                  <Text fontSize={10} fontWeight="bold" color={theme.primaryForeground}>
                    {badge > 99 ? "99+" : String(badge)}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </GlassSurface>
    </View>
  );
}
