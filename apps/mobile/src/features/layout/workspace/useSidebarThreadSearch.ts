import { RegistryContext } from "@effect/atom-react";
import { use } from "react";
import { Platform } from "react-native";

import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "../adaptive-workspace-context";
import { useWorkspaceTabControls, useWorkspaceTabsSelector } from "./WorkspaceTabsContext";

/**
 * The sidebar's thread search. On an iPhone it is Home's own search, because rotating swaps one
 * list for the other. Android's Home already searches with the workspace's sidebar query.
 */
export function useSidebarThreadSearch() {
  const registry = use(RegistryContext);
  const workspace = useWorkspaceTabControls();
  const homeQuery = useWorkspaceTabsSelector((state) => state.tabs.threads.query);
  const { layout, setPrimarySidebarSearchQuery } = useAdaptiveWorkspaceLayout();
  const { panes, primarySidebarSearchQuery } = useWorkspacePaneState();
  if (Platform.OS !== "ios" || Platform.isPad || workspace === null) {
    return { query: primarySidebarSearchQuery, setQuery: setPrimarySidebarSearchQuery };
  }
  return {
    // Portrait keeps the sidebar mounted off screen, where it has nothing to search; the list
    // the page slides aside for says it is visible.
    query: layout.usesSplitView || panes.primarySidebarVisible ? (homeQuery ?? "") : "",
    setQuery: (query: string) => {
      // Native text events can arrive before the render that follows the previous one.
      const search = registry.get(workspace.stateAtom).tabs.threads;
      const resting = search.searchMode === "resting";
      if (query === "") {
        if (!resting || search.query !== "") workspace.cancelSearch("threads");
        return;
      }
      if (resting) {
        // Home reopens its field for an expanded search only, and returns to this offset after it.
        workspace.dispatch({
          type: "scroll",
          tab: "threads",
          offset: workspace.getScrollOffset("threads"),
        });
        workspace.dispatch({ type: "search", tab: "threads" });
        workspace.dispatch({ type: "expand", tab: "threads" });
      }
      workspace.dispatch({ type: "query", tab: "threads", query });
    },
  };
}
