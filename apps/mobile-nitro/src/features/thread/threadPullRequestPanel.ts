import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { StackNavigationProp } from "nitro-ui-navigation";

import type { DetailRoutes } from "../../routes.ts";

/** False when the thread's side panel can't take the pull request right now. */
type PanelOpener = (params: DetailRoutes["PullRequest"]) => boolean;

const openers = new Map<string, PanelOpener>();

/** Lets pull requests opened from this thread, sheets and toasts included, use its side panel. */
export function registerPullRequestPanel(ref: ScopedThreadRef, opener: PanelOpener): () => void {
  const key = scopedThreadKey(ref);
  openers.set(key, opener);
  return () => {
    if (openers.get(key) === opener) openers.delete(key);
  };
}

/** Opens a pull request beside the thread's chat where the panel fits, else full screen. */
export function openPullRequestFromThread(
  navigation: Pick<StackNavigationProp<DetailRoutes>, "push">,
  ref: ScopedThreadRef,
  pullRequest: DetailRoutes["PullRequest"],
): void {
  const params = { ...pullRequest, originThreadId: ref.threadId };
  if (openers.get(scopedThreadKey(ref))?.(params) !== true) navigation.push("PullRequest", params);
}
