import {
  workflowReferenceIssue,
  workflowReferenceLabel,
  workflowReferencePullRequest,
  workflowReferenceThreadId,
} from "@t3tools/client-runtime/workflows";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowRunSubject } from "@t3tools/contracts/workflow";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";

import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import type { OpenWorkflowRelated } from "./WorkflowRelatedPane.tsx";
import { useWorkflowThreadTarget, type WorkflowThreadOpen } from "./WorkflowStepCard.tsx";

/** What a subject is called in one line: its label, then its title when that says more. */
export function workflowSubjectLine(subject: WorkflowRunSubject): string {
  const label = workflowReferenceLabel(subject);
  return subject.title === "" || subject.title === label ? label : `${label} ${subject.title}`;
}

/**
 * Opens a step's or subject's thread: its own screen, or the linked thread sheet, unless
 * `openRelated` shows it beside the run.
 */
export function useOpenWorkflowThread(
  mode: "push" | "replace" = "push",
  openRelated: OpenWorkflowRelated | null = null,
) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  return (target: WorkflowThreadOpen, title: string) => {
    if (target.kind === "linked") {
      const params = {
        viaEnvironmentId: target.viaEnvironmentId,
        environmentId: target.ref.environmentId,
        threadId: target.ref.threadId,
        label: target.label,
        title,
      };
      if (openRelated?.({ kind: "linkedThread", params })) return;
      if (mode === "replace") navigation.replace("LinkedThread", params);
      else navigation.push("LinkedThread", params);
      return;
    }
    const params = { ...target.ref, title, subtitle: "" };
    if (openRelated?.({ kind: "thread", params })) return;
    if (mode === "replace") navigation.replace("Thread", params);
    else navigation.push("Thread", params);
  };
}

/** apps/mobile's useWorkflowSubjectOpener: a subject's own screen, or its web address. */
export function useWorkflowSubjectOpener(
  environmentId: EnvironmentId,
  openRelated: OpenWorkflowRelated | null = null,
) {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const openThread = useOpenWorkflowThread("push", openRelated);
  const threadTarget = useWorkflowThreadTarget(environmentId);
  return (subject: WorkflowRunSubject): (() => void) | null => {
    const title = subject.title === "" ? workflowReferenceLabel(subject) : subject.title;
    const issue = workflowReferenceIssue(subject);
    if (issue !== null) {
      const params = {
        environmentId,
        projectId: issue.projectId,
        tracker: issue.tracker,
        ...(issue.host === undefined ? {} : { host: issue.host }),
        scope: issue.scope,
        issueKey: issue.key,
        title,
        ...(subject.url ? { url: subject.url } : {}),
      };
      return () => {
        if (!openRelated?.({ kind: "issue", params })) navigation.push("Issue", params);
      };
    }
    const pullRequest = workflowReferencePullRequest(subject);
    if (pullRequest !== null) {
      const params = {
        environmentId,
        projectId: pullRequest.projectId,
        repository: pullRequest.repository,
        number: pullRequest.number,
        ...(pullRequest.host === undefined ? {} : { host: pullRequest.host }),
        title,
      };
      return () => {
        if (!openRelated?.({ kind: "pullRequest", params })) navigation.push("PullRequest", params);
      };
    }
    const threadId = workflowReferenceThreadId(subject);
    if (threadId !== null) {
      const target = threadTarget({ threadId, environmentId: null });
      return target === null ? null : () => openThread(target, title);
    }
    const url = subject.url;
    return url === null ? null : () => openUrl(url);
  };
}
