import { NavigationContext, NavigationRouteContext } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use, useState, useSyncExternalStore } from "react";

import { usePaneRole } from "../../components/ui/Pane";
import { isDraftThreadRoute } from "../threads/thread-route-state";
import { useAdaptiveWorkspaceLayout, useWorkspacePaneState } from "./adaptive-workspace-context";

/** Whether this is a chat whose parent is the list. A new chat keeps Back, which leaves its draft. */
function useOverList() {
  const navigation = use(NavigationContext);
  const route = use(NavigationRouteContext);
  const below = useSyncExternalStore(
    (onChange) => navigation?.addListener("state", onChange) ?? (() => {}),
    () => {
      const routes = navigation?.getState()?.routes;
      const index = routes?.findIndex((candidate) => candidate.key === route?.key) ?? -1;
      if (index < 0) return null;
      return index === 0 ? "Home" : (routes?.[index - 1]?.name ?? null);
    },
  );
  // A page on its way out has left the state; its bar must not change as it slides away.
  const [known, setKnown] = useState(below);
  if (below !== null && below !== known) setKnown(below);
  return (below ?? known) === "Home" && !(route && isDraftThreadRoute(route));
}

/**
 * The content pane's sidebar button, or null where there's no sidebar to toggle. On an upright
 * phone only a page `backToList` leads to the list from has one, in place of Back.
 */
export function useSidebarToggle(backToList = false) {
  const gt = useGT();
  const role = usePaneRole();
  const { togglePrimarySidebar, threadListSlides } = useAdaptiveWorkspaceLayout();
  const { panes, sidebarToggleable } = useWorkspacePaneState();
  const overList = useOverList();
  const slides = threadListSlides === true && backToList && overList;
  if (role !== "content" || !(sidebarToggleable || slides)) return null;
  return {
    visible: panes.primarySidebarVisible,
    accessibilityLabel: panes.primarySidebarVisible ? gt`Hide sidebar` : gt`Show sidebar`,
    icon: "sidebar.left",
    onPress: togglePrimarySidebar,
  } as const;
}
