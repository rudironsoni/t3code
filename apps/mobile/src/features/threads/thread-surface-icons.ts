import { Platform } from "react-native";
import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import type { ThreadSurfaceId } from "./thread-surfaces";
import type { ThreadInspectorTarget } from "./thread-inspector-navigation";

export const THREAD_SURFACE_ICONS: Record<ThreadSurfaceId, AppSymbolName> = {
  chat: "bubble.left",
  agents: "person.2",
  "side-chats": "bubble.left.and.bubble.right",
  background: "bolt.horizontal.circle",
  links: "link",
  diffs: "file.diff",
  files: "folder",
  browser: "globe",
  devices: "iphone",
  terminal: "terminal",
};

/** Icons for preview targets shown as tabs of their own. */
export const THREAD_PREVIEW_TAB_ICONS: Record<
  NonNullable<ThreadInspectorTarget["tab"]>["icon"],
  AppSymbolName
> = {
  pullRequest: PullRequestGlyph.pullRequest,
};

/** iOS menus take SF Symbols only, and the diff icon is a drawn one; Android draws its own. */
export function threadSurfaceMenuIcon(id: ThreadSurfaceId) {
  if (id === "diffs") return Platform.OS === "ios" ? "plus.forwardslash.minus" : "file.diff";
  const icon = THREAD_SURFACE_ICONS[id];
  return typeof icon === "string" ? icon : icon.ios;
}
