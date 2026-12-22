import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import type { ThreadSurfaceId } from "./ThreadSurfaceDock";
import type { ThreadInspectorTarget } from "./thread-inspector-navigation";

export const THREAD_SURFACE_ICONS: Record<ThreadSurfaceId, AppSymbolName> = {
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

/** Icons for preview targets shown as tabs of their own. */
export const THREAD_PREVIEW_TAB_ICONS: Record<
  NonNullable<ThreadInspectorTarget["tab"]>["icon"],
  AppSymbolName
> = {
  pullRequest: PullRequestGlyph.pullRequest,
};
