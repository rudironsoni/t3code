import { useAtomValue } from "@effect/atom-react";
import { resolvePickableEnvironments } from "@t3tools/client-runtime/pull-request-environments";
import { pullRequestReviewKey } from "@t3tools/client-runtime/pull-request-review-drafts";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { useMemo } from "react";

import { forgeEnvironmentsAtom } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentProjects } from "../../state/threads.ts";
import type { PullRequestParams } from "./pullRequestDiff.ts";

const chosenEnvironmentAtom = Atom.family((_pullRequest: string) =>
  Atom.make<EnvironmentId | null>(null).pipe(Atom.setIdleTTL(5 * 60_000)),
);

/**
 * Which environment runs the pull request's agent work and checkouts, as desktop's
 * ActOnEnvironmentPicker chooses it. A pull request opened from a thread stays on that thread's.
 */
export function usePullRequestActingEnvironment(params: PullRequestParams) {
  const { environmentId, projectId, originThreadId } = params;
  const chosenAtom = chosenEnvironmentAtom(pullRequestReviewKey(params));
  const chosen = useAtomValue(chosenAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environments = useAtomValue(forgeEnvironmentsAtom);
  return useMemo(() => {
    const options =
      originThreadId === undefined
        ? resolvePickableEnvironments({ environmentId, projectId }, projects, environments)
        : [];
    const picked = options.find((option) => option.environmentId === chosen);
    const project = projects.find(
      (candidate) => candidate.environmentId === environmentId && candidate.id === projectId,
    );
    return {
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
  }, [chosen, chosenAtom, environmentId, environments, originThreadId, projectId, projects]);
}
