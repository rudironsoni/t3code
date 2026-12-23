import { useRoute } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { createContext, use } from "react";

import type { AppBarAction } from "../../components/ui/AppBar";
import { InspectorMaximizeContext, useInspectorMaximizeIcon } from "../layout/inspector-bar-store";
import type { PullRequestFileParams, PullRequestOriginThread } from "./usePullRequestDiff";

/** Set for change request screens shown in a thread's side panel, beside its chat. */
export const PullRequestPaneContext = createContext<{
  readonly thread: PullRequestOriginThread;
  readonly onMaximize: (route: { readonly name: string; readonly params?: object }) => void;
  /** `PullRequestPaneShownContext` as of now, for work that finishes after a render. */
  readonly isShown: () => boolean;
} | null>(null);

/**
 * Whether the panel is on screen and nothing on the host covers it. Its own navigator can't tell:
 * the top screen in there counts as focused even then. Always true where there is no panel.
 */
export const PullRequestPaneShownContext = createContext(true);

/** The bar buttons a screen adds in the side panel; none where it has a page of its own. */
export function usePullRequestPaneActions(): ReadonlyArray<AppBarAction> {
  const gt = useGT();
  const pane = use(PullRequestPaneContext);
  const route = useRoute();
  const panel = use(InspectorMaximizeContext);
  const maximize = useInspectorMaximizeIcon();
  return pane
    ? [
        {
          accessibilityLabel: maximize.maximized ? gt`Restore panel` : gt`Maximize`,
          icon: maximize.icon,
          onPress: () => (panel ? panel.toggle() : pane.onMaximize(route)),
        },
      ]
    : [];
}

type OpenFile = (params: PullRequestFileParams) => void;
const panes = new Map<string, OpenFile>();

/** Lets a sheet over the thread `routeKey` open a diff in the panel beneath it. */
export function registerPullRequestPane(routeKey: string, openFile: OpenFile): () => void {
  panes.set(routeKey, openFile);
  return () => {
    if (panes.get(routeKey) === openFile) panes.delete(routeKey);
  };
}

/** False when the route under the sheet shows no change request in its side panel. */
export function openPullRequestPaneFile(
  routeKey: string | undefined,
  params: PullRequestFileParams,
): boolean {
  const openFile = routeKey === undefined ? undefined : panes.get(routeKey);
  openFile?.(params);
  return openFile !== undefined;
}
