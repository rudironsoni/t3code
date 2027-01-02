import { useGT } from "gt-react-native";

import type { ThreadInspectorTarget } from "./thread-inspector-navigation";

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
export function threadPreviewTabId(target: ThreadInspectorTarget): ThreadPreviewTabId {
  // Links to one pull request differ in the comment, summary or press they carry, not in its tab.
  if (target.type === "pullRequest" && target.pullRequest) {
    const { environmentId, projectId, host, repository, number } = target.pullRequest;
    return `preview:${JSON.stringify([environmentId, projectId, host, repository, number])}`;
  }
  const { from: _from, ...identity } = target;
  return `preview:${JSON.stringify(identity)}`;
}

/** A surface the thread offers as a panel tab; `undefined` leaves it out where it cannot apply. */
export interface ThreadSurfaceEntry {
  readonly badge?: number;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}

export type ThreadSurfaceEntries = Partial<Record<ThreadSurfaceId, ThreadSurfaceEntry>>;

/** The tab an inspector pane belongs to: a preview that names itself is a tab of its own. */
export function panelTabForInspectorMode(
  mode: string,
  previewTarget: ThreadInspectorTarget | undefined,
): ThreadPanelTabId {
  if (mode === "preview" && previewTarget?.tab !== undefined) {
    return threadPreviewTabId(previewTarget);
  }
  // A thread opened from a list shows in that list's tab, which it goes back to.
  if (
    mode === "preview" &&
    previewTarget?.from !== undefined &&
    (previewTarget.type === "thread" || previewTarget.type === "linkedThread")
  ) {
    return previewTarget.from;
  }
  if (mode === "git") return "diffs";
  if (mode === "links") return "links";
  if (mode === "side-chats") return "side-chats";
  if (mode === "background") return "background";
  if (mode === "files" || mode === "route") return "files";
  if (mode === "preview" && previewTarget?.type === "device") return "devices";
  if (mode === "preview" && previewTarget?.type === "terminal") return "terminal";
  if (mode === "preview" && previewTarget?.type === "browser") return "browser";
  return "agents";
}

export const THREAD_SURFACE_ORDER: ReadonlyArray<ThreadSurfaceId> = [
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

/** A captain's agents are the threads it runs, so its tab is named after them. */
export function useThreadSurfaceLabels(isCaptain: boolean): Record<ThreadSurfaceId, string> {
  const gt = useGT();
  return {
    chat: gt`Chat`,
    agents: isCaptain ? gt`Threads` : gt`Agents`,
    "side-chats": gt`Side chats`,
    background: gt`Background work`,
    links: gt`Links`,
    diffs: gt`Diffs`,
    files: gt`Files`,
    browser: gt`Browser`,
    devices: gt`Devices`,
    terminal: gt`Terminal`,
  };
}
