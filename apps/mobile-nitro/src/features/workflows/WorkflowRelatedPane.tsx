import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";

import {
  SplitInspector,
  useCanUseSplitInspector,
  useOptionalSplitView,
} from "../../navigation/splitView.ts";
import type { DetailRoutes, WorkflowRelatedTarget } from "../../routes.ts";
import { IssueScreen } from "../issues/IssueScreen.tsx";
import { PullRequestScreen } from "../pull-requests/PullRequestScreen.tsx";
import { LinkedThreadScreen } from "../thread/LinkedThreadScreen.tsx";
import { ThreadScreen } from "../thread/ThreadScreen.tsx";

export type OpenWorkflowRelated = (target: WorkflowRelatedTarget) => boolean;

/**
 * apps/mobile's useOpenWorkflowRelated: shows a run's thread or subject in the inspector column
 * beside it. Null where the column does not fit, so callers push instead.
 */
export function useOpenWorkflowRelated(): OpenWorkflowRelated | null {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes, "WorkflowRun">>();
  const split = useOptionalSplitView();
  const canUseInspector = useCanUseSplitInspector();
  if (!canUseInspector) return null;
  return (related) => {
    navigation.setParams({ related });
    // revealKey opens a subject only once per route; a column closed since needs asking again.
    split?.showInspector();
    return true;
  };
}

/** apps/mobile's WorkflowRelatedPane. Render only where `useCanUseSplitInspector()` holds. */
export function WorkflowRelatedInspector(props: { readonly related: WorkflowRelatedTarget }) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const { related } = props;
  const key = JSON.stringify(related);
  const title =
    related.kind === "linkedThread"
      ? (related.params.title ?? related.params.label)
      : related.params.title;
  const render = () => {
    switch (related.kind) {
      case "thread":
        return (
          <ThreadScreen
            inspectorPreview={{
              ...related.params,
              onMaximize: () => navigation.push("Thread", related.params),
            }}
          />
        );
      case "linkedThread":
        return (
          <LinkedThreadScreen
            inspector={{
              ...related.params,
              onMaximize: () => navigation.push("LinkedThread", related.params),
            }}
          />
        );
      case "issue":
        return <IssueScreen params={related.params} />;
      case "pullRequest":
        return <PullRequestScreen params={related.params} />;
    }
  };
  return (
    <SplitInspector
      config={{
        active: key,
        panes: [{ key, title, render }],
        revealKey: key,
      }}
    />
  );
}
