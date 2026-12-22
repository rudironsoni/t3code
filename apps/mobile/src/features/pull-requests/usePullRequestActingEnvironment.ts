import { useAtomValue } from "@effect/atom-react";
import { resolvePickableEnvironments } from "@t3tools/client-runtime/pull-request-environments";
import { pullRequestReviewKey } from "@t3tools/client-runtime/pull-request-review-drafts";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { use, useMemo } from "react";

import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects } from "../../state/entities";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { PullRequestPaneContext } from "./pullRequestPaneContext";
import type { PullRequestParams } from "./usePullRequestDiff";

const chosenEnvironmentAtom = Atom.family((_pullRequest: string) =>
  Atom.make<EnvironmentId | null>(null).pipe(Atom.setIdleTTL(5 * 60_000)),
);

/**
 * Which environment runs the change request's agent work and checkouts. Opened from a thread, it
 * stays on that thread's; reads, comments and merges always stay on the change request's own.
 */
export function usePullRequestActingEnvironment(params: PullRequestParams) {
  const environmentId = EnvironmentId.make(params.environmentId);
  const projectId = ProjectId.make(params.projectId);
  const inPane = use(PullRequestPaneContext) !== null;
  const fixed = inPane || params.originThread !== undefined;
  const chosenAtom = chosenEnvironmentAtom(pullRequestReviewKey(params));
  const chosen = useAtomValue(chosenAtom);
  const projects = useProjects();
  const environments = useWorkspaceEnvironments();
  return useMemo(() => {
    const options = fixed
      ? []
      : resolvePickableEnvironments(
          { environmentId, projectId },
          projects,
          environments.map((environment) => ({
            environmentId: environment.environmentId,
            label: environment.environmentLabel,
          })),
        );
    const picked = options.find((option) => option.environmentId === chosen);
    const project = projects.find(
      (candidate) => candidate.environmentId === environmentId && candidate.id === projectId,
    );
    return {
      /** Empty when there is nowhere else to act. */
      options,
      acting: {
        environmentId: picked?.environmentId ?? environmentId,
        projectId: picked?.projectId ?? projectId,
        workspaceRoot: picked?.workspaceRoot ?? project?.workspaceRoot ?? null,
        /** The environment's name when it is not the one the page is read from. */
        elsewhere: picked && picked.environmentId !== environmentId ? picked.label : null,
      },
      choose: (next: EnvironmentId) => appAtomRegistry.set(chosenAtom, next),
    };
  }, [chosen, chosenAtom, environmentId, environments, fixed, projectId, projects]);
}
