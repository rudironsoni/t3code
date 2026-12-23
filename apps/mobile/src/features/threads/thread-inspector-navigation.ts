import { StackActions, useNavigation, type NavigationState } from "@react-navigation/native";
import { createContext, use } from "react";

import { resolveMobileSideThreadPresentation } from "@t3tools/client-runtime/side-thread";

import { useWorkspacePaneState } from "../layout/AdaptiveWorkspaceLayout";
import { InspectorTabWindowContext } from "../layout/inspector-bar-store";
import type { PullRequestParams } from "../pull-requests/usePullRequestDiff";

export type ThreadInspectorMode =
  | "route"
  | "git"
  | "files"
  | "agents"
  | "side-chats"
  | "background"
  | "links"
  | "preview";

/** A panel list a preview can be opened from, and so goes back to. */
export type ThreadPanelListMode = "agents" | "side-chats" | "background" | "links";

export type ThreadInspectorTarget = {
  /** "linkedThread" is a thread on a linked environment, read through `linked.viaEnvironmentId`. */
  readonly type:
    | "thread"
    | "linkedThread"
    | "device"
    | "localPreview"
    | "terminal"
    | "browser"
    | "pullRequest";
  readonly environmentId: string;
  readonly threadId: string;
  /** The panel list it was opened from: its Back, swipe and Android Back return there. */
  readonly from?: ThreadPanelListMode;
  readonly linked?: {
    readonly viaEnvironmentId: string;
    readonly label: string;
    readonly title?: string;
  };
  readonly deviceKey?: string;
  /** The environment's localhost page a "localPreview" shows. */
  readonly url?: string;
  /** The session a "terminal" shows; without one it shows the thread's running terminal. */
  readonly terminalId?: string;
  /** The tab a "browser" shows first. */
  readonly tabId?: string;
  /** The change request a "pullRequest" shows; the target's thread is the chat beside it. */
  readonly pullRequest?: PullRequestParams;
  /** Names this target when it is shown as a tab. */
  readonly tab?: { readonly label: string; readonly icon: "pullRequest" };
};

export const ThreadInspectorNavigationContext = createContext<
  ((target: ThreadInspectorTarget) => void) | null
>(null);

/** The panel list a component is drawn in, so whatever it opens in the panel goes back to it. */
export const ThreadPanelListContext = createContext<ThreadPanelListMode | null>(null);

export function useOpenThreadInspector() {
  const navigation = useNavigation();
  const { fileInspector } = useWorkspacePaneState();
  const openInInspector = use(ThreadInspectorNavigationContext);
  const inTabWindow = use(InspectorTabWindowContext);
  const list = use(ThreadPanelListContext);
  return (
    source: { readonly environmentId: string; readonly threadId: string },
    opened: ThreadInspectorTarget,
  ) => {
    const target = list !== null && opened.from === undefined ? { ...opened, from: list } : opened;
    // A thread's own panel window always has room for its previews, and threads opened from one of
    // its lists stay in it so Back returns to the list; elsewhere threads need the column.
    const panelTarget = target.type !== "thread" && target.type !== "linkedThread";
    const presentation = resolveMobileSideThreadPresentation({
      inspectorAvailable: fileInspector.supported || panelTarget || inTabWindow,
    });
    if (presentation === "full-screen") return false;
    if (openInInspector) openInInspector(target);
    else {
      if (!isNearestThreadRoute(navigation.getState(), source)) return false;
      navigation.dispatch(
        StackActions.popTo("Thread", { ...source, inspector: target }, { merge: true }),
      );
    }
    return true;
  };
}

/** Return to the chat under the file stack, whether it opened the file directly or in its inspector. */
export function fileReturnToThread(
  state: NavigationState | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  if (state) {
    let index = state.index;
    while (state.routes[index]?.name === "ThreadFile") index--;
    const host = state.routes[index];
    if (host?.name === "Thread" && index < state.index) {
      const { inspector } = (host.params ?? {}) as { inspector?: ThreadInspectorTarget };
      const revealInspector = inspector?.type === "thread" && matchesThread(inspector, thread);
      if (revealInspector || matchesThread(host.params, thread)) {
        // The file screen's text-selection guard swallows POP but re-dispatches POP_TO.
        return {
          action: StackActions.popTo("Thread", undefined, { merge: true }),
          revealInspector,
        };
      }
    }
  }
  return { action: StackActions.replace("Thread", thread), revealInspector: false };
}

/** Closes the screens above `thread`, or opens it when the nearest thread route is another one. */
export function useReturnToThread() {
  const navigation = useNavigation();
  return (thread: { readonly environmentId: string; readonly threadId: string }) =>
    navigation.dispatch(
      isNearestThreadRoute(navigation.getState(), thread)
        ? StackActions.popTo("Thread", thread, { merge: true })
        : StackActions.replace("Thread", thread),
    );
}

/** Goes back to `thread` when it is the nearest thread route, so it is not stacked twice. */
export function useOpenThread() {
  const navigation = useNavigation();
  return (thread: { readonly environmentId: string; readonly threadId: string }) =>
    navigation.dispatch(
      isNearestThreadRoute(navigation.getState(), thread)
        ? StackActions.popTo("Thread", thread, { merge: true })
        : StackActions.push("Thread", thread),
    );
}

// `Thread` has no `getId`, so `popTo("Thread")` lands on the nearest one whatever thread it shows.
function isNearestThreadRoute(
  state:
    | { readonly routes: ReadonlyArray<{ readonly name: string; readonly params?: object }> }
    | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  const params = state?.routes.findLast((route) => route.name === "Thread")?.params;
  return matchesThread(params, thread);
}

function matchesThread(
  params: object | undefined,
  thread: { readonly environmentId: string; readonly threadId: string },
) {
  return (
    params !== undefined &&
    "environmentId" in params &&
    params.environmentId === thread.environmentId &&
    "threadId" in params &&
    params.threadId === thread.threadId
  );
}
