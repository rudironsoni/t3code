import { useGT } from "gt-react-native";
import { Platform, Pressable, View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import type { ThreadInspectorTarget } from "./thread-inspector-navigation";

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
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

export type ThreadSurfaceDockEntries = Partial<Record<ThreadSurfaceId, ThreadSurfaceDockEntry>>;

const BUTTON_SIZE = 44;
const DOCK_PADDING = 4;
const DOCK_HEIGHT = BUTTON_SIZE + DOCK_PADDING * 2;
const DOCK_GAP = 8;
/** Room the dock takes under the composer, on top of the composer's own bottom inset and gutter. */
export const THREAD_SURFACE_DOCK_RESERVE = DOCK_HEIGHT + DOCK_GAP - 6;
/** Room a tab keeps clear above the dock's bottom inset so the dock covers none of it. */
export const THREAD_SURFACE_DOCK_FOOTER_HEIGHT = DOCK_HEIGHT + DOCK_GAP;

const IN_PLACE_TABS: ReadonlySet<ThreadSurfaceId> = new Set(["agents", "links", "diffs", "files"]);

/**
 * The entries as the tab view offers them: Chat closes it, and surfaces that are routes of their
 * own close it first, so the route isn't pushed under it.
 */
export function tabViewDockEntries(
  entries: ThreadSurfaceDockEntries,
  close: (then?: () => void) => void,
): ThreadSurfaceDockEntries {
  const result: ThreadSurfaceDockEntries = {};
  for (const id of ORDER) {
    const entry = entries[id];
    if (entry === undefined) continue;
    result[id] =
      id === "chat"
        ? { ...entry, onPress: () => close() }
        : IN_PLACE_TABS.has(id)
          ? entry
          : { ...entry, onPress: () => close(entry.onPress) };
  }
  return result;
}

/** The tab an inspector pane belongs to. */
export function dockTabForInspectorMode(
  mode: string,
  previewTarget: ThreadInspectorTarget | undefined,
): ThreadSurfaceId {
  if (mode === "git") return "diffs";
  if (mode === "links") return "links";
  if (mode === "files" || mode === "route") return "files";
  if (mode === "preview" && previewTarget?.type === "device") return "devices";
  return "agents";
}

const ORDER: ReadonlyArray<ThreadSurfaceId> = [
  "chat",
  "agents",
  "links",
  "diffs",
  "files",
  "browser",
  "devices",
  "terminal",
];

const ICONS: Record<ThreadSurfaceId, AppSymbolName> = {
  chat: "bubble.left",
  agents: "person.2",
  links: PullRequestGlyph.pullRequest,
  diffs: "file.diff",
  files: "folder",
  browser: "globe",
  devices: "iphone",
  terminal: "terminal",
};

/** The thread's surfaces as one row of tabs, floating at the bottom of whichever is on screen. */
export function ThreadSurfaceDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
  readonly bottom: number;
}) {
  const gt = useGT();
  const { themeAppearance } = useAppearancePreferences();
  const labels: Record<ThreadSurfaceId, string> = {
    chat: gt`Chat`,
    agents: gt`Agents`,
    links: gt`Linked pull requests and issues`,
    diffs: gt`Diffs`,
    files: gt`Files`,
    browser: gt`Browser`,
    devices: gt`Devices`,
    terminal: gt`Terminal`,
  };
  const ids = ORDER.filter((id) => props.entries[id] !== undefined);
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: props.bottom }}
      className="items-center"
    >
      <GlassSurface
        chrome={Platform.OS === "ios" && themeAppearance === "dark" ? "none" : undefined}
        tintColor={Platform.OS === "ios" ? null : undefined}
        className={Platform.OS === "ios" ? "bg-transparent" : undefined}
        style={{ borderRadius: DOCK_HEIGHT / 2 }}
      >
        <View
          className="flex-row items-center"
          style={{ padding: DOCK_PADDING, height: DOCK_HEIGHT }}
        >
          {ids.map((id) => {
            const entry = props.entries[id]!;
            const selected = id === props.active;
            const badge = entry.badge ?? 0;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={labels[id]}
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
                  width: BUTTON_SIZE,
                  height: BUTTON_SIZE,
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
    </View>
  );
}
