import { useGT } from "gt-react-native";
import { View } from "react-native";

import type { ThreadInspectorTarget } from "./thread-inspector-navigation";
import { DOCK_HEIGHT } from "./thread-surface-dock-metrics";
import { ThreadSurfaceTabBar } from "./ThreadSurfaceTabBar";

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

/** A surface the dock offers; `undefined` leaves it out where it cannot apply. */
export interface ThreadSurfaceDockEntry {
  readonly badge?: number;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

export type ThreadSurfaceDockEntries = Partial<Record<ThreadSurfaceId, ThreadSurfaceDockEntry>>;

const DOCK_GAP = 8;
/** Room the dock takes under the composer, on top of the composer's own bottom inset and gutter. */
export const THREAD_SURFACE_DOCK_RESERVE = DOCK_HEIGHT + DOCK_GAP - 6;
/** Room a tab keeps clear above the dock's bottom inset so the dock covers none of it. */
export const THREAD_SURFACE_DOCK_FOOTER_HEIGHT = DOCK_HEIGHT + DOCK_GAP;

const IN_PLACE_TABS: ReadonlySet<ThreadSurfaceId> = new Set([
  "agents",
  "side-chats",
  "background",
  "links",
  "diffs",
  "files",
]);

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
  if (mode === "side-chats") return "side-chats";
  if (mode === "background") return "background";
  if (mode === "files" || mode === "route") return "files";
  if (mode === "preview" && previewTarget?.type === "device") return "devices";
  return "agents";
}

const ORDER: ReadonlyArray<ThreadSurfaceId> = [
  "chat",
  "agents",
  "side-chats",
  "background",
  "links",
  "diffs",
  "files",
  "browser",
  "devices",
  "terminal",
];

/** The thread's surfaces as one row of tabs, floating at the bottom of whichever is on screen. */
export function ThreadSurfaceDock(props: {
  readonly entries: ThreadSurfaceDockEntries;
  readonly active: ThreadSurfaceId;
  readonly bottom: number;
}) {
  const gt = useGT();
  const labels: Record<ThreadSurfaceId, string> = {
    chat: gt`Chat`,
    agents: gt`Agents`,
    "side-chats": gt`Side chats`,
    background: gt`Background work`,
    links: gt`Links`,
    diffs: gt`Diffs`,
    files: gt`Files`,
    browser: gt`Browser`,
    devices: gt`Devices`,
    terminal: gt`Terminal`,
  };
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 0, right: 0, bottom: props.bottom }}
      className="items-center"
    >
      <ThreadSurfaceTabBar
        ids={ORDER.filter((id) => props.entries[id] !== undefined)}
        entries={props.entries}
        active={props.active}
        labels={labels}
      />
    </View>
  );
}
