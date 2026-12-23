import { SurfaceTabBarView } from "app-t3uikit";
import { Platform } from "nitro-ui-core";
import { isLiquidGlassSupported } from "nitro-ui-glass";
import {
  registerView,
  Text,
  View,
  type SharedViewProps,
  viewPropsSetters,
} from "nitro-ui-renderer";
import { msg } from "gt-i18n";
import { useCallback, useLayoutEffect, useRef } from "react";

import { useMessages } from "../../i18n/messages.ts";

import { useScreenSize } from "./embedWidth.ts";
import type { ThreadInspectorPreviewTarget } from "./threadInspectorContext.ts";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

export type ThreadSurfaceId =
  | "chat"
  | "agents"
  | "side-chats"
  | "background"
  | "links"
  | "diffs"
  | "files"
  | "browser"
  | "devices"
  | "terminal";

/** The tab of one preview target that names itself, rather than a kind of surface. */
export type ThreadPreviewTabId = `preview:${string}`;
export type ThreadPanelTabId = ThreadSurfaceId | ThreadPreviewTabId;

export function isThreadPreviewTabId(id: ThreadPanelTabId): id is ThreadPreviewTabId {
  return id.startsWith("preview:");
}

/** The same target always gets the same tab, whichever pane it was opened from. */
export function threadPreviewTabId(target: ThreadInspectorPreviewTarget): ThreadPreviewTabId {
  // Links to one pull request differ in the comment, summary or press they carry, not in its tab.
  if (target.type === "pullRequest") {
    const { environmentId, projectId, host, repository, number } = target.pullRequest;
    return `preview:${JSON.stringify([environmentId, projectId, host, repository, number])}`;
  }
  const { fromAgents: _fromAgents, ...identity } = target as ThreadInspectorPreviewTarget & {
    readonly fromAgents?: boolean;
  };
  return `preview:${JSON.stringify(identity)}`;
}

/** Icons for preview targets shown as tabs of their own. */
export const THREAD_PREVIEW_TAB_ICONS: Record<
  NonNullable<ThreadInspectorPreviewTarget["tab"]>["icon"],
  string
> = { pullRequest: "arrow.triangle.pull" };

/** A surface the dock offers; `undefined` leaves it out where it cannot apply. */
export interface ThreadSurfaceDockEntry {
  readonly badge?: number;
  readonly onPress: () => void;
}

export type ThreadSurfaceDockEntries = Partial<Record<ThreadSurfaceId, ThreadSurfaceDockEntry>>;

const BUTTON_SIZE = 44;
const DOCK_PADDING = 4;
const DOCK_HEIGHT = BUTTON_SIZE + DOCK_PADDING * 2;
/** Room a tab keeps clear above the dock's bottom edge for the dock floating over it. */
export const THREAD_SURFACE_DOCK_SPACE = DOCK_HEIGHT + 8;

/**
 * Where the dock's frame ends above the screen edge. On iOS its glass lines up with the home
 * screen's system tab bar, which sits inside the bottom safe area (measured on device), and never
 * closer than 8 pt to the edge (Home-button iPhones).
 */
export function threadSurfaceDockBottom(safeAreaBottom: number) {
  return Platform.OS === "ios" ? Math.max(safeAreaBottom - 26, 8) : safeAreaBottom + 8;
}

/** Tabs shrink below 44 pt when a full dock would overflow the screen. */
function useTabWidth(count: number) {
  const { width } = useScreenSize();
  if (width <= 0) return BUTTON_SIZE;
  return Math.min(BUTTON_SIZE, (width - 16 - DOCK_PADDING * 2) / Math.max(count, 1));
}

export const THREAD_SURFACES: ReadonlyArray<readonly [ThreadSurfaceId, string, string]> = [
  ["chat", "bubble.left", msg("Chat")],
  ["agents", "person.2", msg("Agents")],
  ["side-chats", "bubble.left.and.bubble.right", msg("Side chats")],
  ["background", "bolt.horizontal.circle", msg("Background work")],
  ["links", "arrow.triangle.pull", msg("Links")],
  ["diffs", "plus.forwardslash.minus", msg("Diffs")],
  ["files", "folder", msg("Files")],
  ["browser", "globe", msg("Browser")],
  ["devices", "iphone", msg("Devices")],
  ["terminal", "terminal", msg("Terminal")],
];

interface NativeSurfaceTabBarProps extends SharedViewProps {
  ids?: ReadonlyArray<string>;
  symbols?: ReadonlyArray<string>;
  labels?: ReadonlyArray<string>;
  badges?: ReadonlyArray<number>;
  selectedId?: string;
  selectedColor?: string;
  appearance?: string;
}

declare module "nitro-ui-renderer" {
  interface ViewDefinitionMap {
    SurfaceTabBarView: { view: SurfaceTabBarView; props: NativeSurfaceTabBarProps };
  }
}

const NativeSurfaceTabBar = registerView("SurfaceTabBarView", () => new SurfaceTabBarView(), {
  ...viewPropsSetters,
  ids: (view, value) => {
    view.ids = value ? [...value] : [];
  },
  symbols: (view, value) => {
    view.symbols = value ? [...value] : [];
  },
  labels: (view, value) => {
    view.labels = value ? [...value] : [];
  },
  badges: (view, value) => {
    view.badges = value ? [...value] : [];
  },
  selectedId: (view, value) => {
    view.selectedId = value ?? "";
  },
  selectedColor: (view, value) => {
    view.selectedColor = value ?? "";
  },
  appearance: (view, value) => {
    view.appearance = value ?? "light";
  },
});

/** The system tab bar, so the dock slides and refracts like the home tabs. */
function NativeDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
}) {
  const theme = useTheme();
  const m = useMessages();
  const surfaces = THREAD_SURFACES.filter(([id]) => props.entries[id] !== undefined);
  const tabWidth = useTabWidth(surfaces.length);
  const latest = useRef(props.entries);
  useLayoutEffect(() => {
    latest.current = props.entries;
  });
  const ref = useCallback((view: SurfaceTabBarView | null) => {
    if (view === null) return;
    view.setOnSelect((id) => latest.current[id as ThreadSurfaceId]?.onPress());
    return () => {
      view.setOnSelect(undefined);
    };
  }, []);
  return (
    <View layout={{ alignItems: "center" }}>
      <NativeSurfaceTabBar
        // UIKit loses accessible names when updating nil-titled items in place.
        key={surfaces.map(([id]) => id).join(":")}
        ids={surfaces.map(([id]) => id)}
        symbols={surfaces.map(([, icon]) => icon)}
        labels={surfaces.map(([, , label]) => m(label))}
        badges={surfaces.map(([id]) => props.entries[id]?.badge ?? 0)}
        selectedId={props.active}
        selectedColor={theme.primary}
        appearance={theme.appearance}
        layout={{ width: surfaces.length * tabWidth + DOCK_PADDING * 2, height: DOCK_HEIGHT }}
        ref={ref}
      />
    </View>
  );
}

/** apps/mobile's ThreadSurfaceDock: the thread's surfaces as one row of tabs. */
export function ThreadSurfaceDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
}) {
  if (Platform.OS === "ios" && isLiquidGlassSupported) return <NativeDock {...props} />;
  return <ButtonDock {...props} />;
}

function ButtonDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
}) {
  const theme = useTheme();
  const tabWidth = useTabWidth(
    THREAD_SURFACES.filter(([id]) => props.entries[id] !== undefined).length,
  );
  return (
    <View layout={{ alignItems: "center" }}>
      <GlassSurface
        cornerRadius={DOCK_HEIGHT / 2}
        layout={{ flexDirection: "row", padding: DOCK_PADDING, height: DOCK_HEIGHT }}
      >
        {THREAD_SURFACES.map(([id, icon]) => {
          const entry = props.entries[id];
          if (entry === undefined) return null;
          const selected = id === props.active;
          const badge = entry.badge ?? 0;
          return (
            <Pressable
              key={id}
              onPress={entry.onPress}
              layout={{
                width: tabWidth,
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
