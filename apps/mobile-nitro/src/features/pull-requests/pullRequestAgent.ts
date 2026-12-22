import { useAtomValue } from "@effect/atom-react";
import {
  appendPullRequestAgentPrompt,
  pullRequestAgentRequest,
  pullRequestAgentThread,
  pullRequestComposerContext,
  type PullRequestAgentTask,
} from "@t3tools/client-runtime/pull-request-agent-tasks";
import {
  makePullRequestCommentHandoffs,
  pullRequestTaskInComposer,
  type PullRequestHandoff,
} from "@t3tools/client-runtime/pull-request-handoff";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { PULL_REQUEST_ACTIVITY_STALE_TIME_MS } from "@t3tools/client-runtime/state/pull-requests";
import { executeAtomQuery, isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import { visibleLinkedThreads } from "@t3tools/client-runtime/state/threads";
import { threadPullRequestLinkMode } from "@t3tools/client-runtime/thread-pull-request-compatibility";
import { normalizeThreadPullRequestKey } from "@t3tools/client-runtime/thread-pull-requests";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
} from "@t3tools/contracts/auth";
import { type ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestDetail,
  PullRequestLinkedThreadsResult,
} from "@t3tools/contracts/pullRequest";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg, select } from "gt-i18n";
import { useRef } from "react";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";

import { m as mNow, type MessageResolver, useMessages } from "../../i18n/messages.ts";
import { usePaneControls } from "../../navigation/paneControls.ts";
import { randomUUID } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { addHandoffToComposer } from "../../state/composerHandoff.ts";
import { formatQueryError, pullRequests } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { readComposerDraft, waitForComposerDraftsLoaded } from "../../state/composerDrafts.ts";
import { beginNewChatFromPullRequest } from "../../state/newChat.ts";
import {
  addPullRequestContext,
  readPendingReviewComments,
  upsertReviewContexts,
  waitForReviewCommentsLoaded,
} from "../../state/reviewComments.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { environmentProjects, environmentThreadShells } from "../../state/threads.ts";
import { alert, chooseOption, impactHaptic, showToast } from "../../ui/uikit.ts";
import { queueComposerDraft } from "../thread/Composer.tsx";
import { usePullRequestActingEnvironment } from "./pullRequestActingEnvironment.ts";
import { changeRequestTerm, changeRequestTermKind } from "./pullRequestActions.ts";
import { pullRequestTarget, type PullRequestParams } from "./pullRequestDiff.ts";
import { usePullRequestConnected } from "./pullRequestPermissions.ts";

const { buildFixFindingsHandoff } = makePullRequestCommentHandoffs(markdownHtmlComments);

export type LinkedThread = PullRequestLinkedThreadsResult["threads"][number];

const BRIEF_TOAST_MS = 2_200;
const ACTION_TOAST_MS = 6_000;
let briefToastTimer: ReturnType<typeof setTimeout> | undefined;

/** A toast that says something is done, may offer what to do next, and leaves by itself. */
export function showBriefToast(
  message: string,
  action?: { readonly title: string; readonly onPress: () => void },
): void {
  impactHaptic();
  clearTimeout(briefToastTimer);
  const dismiss = showToast({
    message,
    actionTitle: action?.title ?? "",
    onAction: () => {
      clearTimeout(briefToastTimer);
      action?.onPress();
    },
    onDismiss: () => clearTimeout(briefToastTimer),
  });
  briefToastTimer = setTimeout(dismiss, action ? ACTION_TOAST_MS : BRIEF_TOAST_MS);
}

const NO_THREADS = Atom.make(AsyncResult.initial<PullRequestLinkedThreadsResult, never>(false));

/** apps/mobile's pullRequestAgentActions. */
export function pullRequestAgentActions(
  pr: PullRequestDetail,
  canWatch: boolean,
  resolve: MessageResolver,
) {
  const term = changeRequestTermKind(changeRequestTerm(pr.provider));
  return [
    {
      task: "ask",
      title: resolve(msg("Ask a question")),
      icon: "bubble.left.and.text.bubble.right",
      disabled: false,
    },
    {
      task: "explain",
      title: resolve(
        msg`Explain this ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
      ),
      icon: "book",
      disabled: false,
    },
    {
      task: "feedback",
      title: resolve(msg("Address feedback")),
      icon: "wrench.and.screwdriver",
      disabled: pr.state !== "open",
    },
    {
      task: "conflicts",
      title: resolve(msg("Resolve conflicts")),
      icon: "arrow.triangle.branch",
      disabled: pr.state !== "open" || pr.mergeability !== "conflicting",
    },
    {
      task: "watch",
      title: resolve(
        msg`Watch ${select({ term }, { mr: "MR", cr: "change request", other: "PR" })}`,
      ),
      icon: "eye",
      disabled: pr.state !== "open" || !canWatch,
    },
  ] as const;
}

/**
 * apps/mobile's usePullRequestThreads and usePullRequestAgentActions: the threads linked to the
 * pull request, and helpers that open one of them (or a new thread in the PR's worktree) with the
 * PR as context and the helper's prompt in the composer. Threads are those of the environment
 * chosen to act on the pull request; the pull request itself is read from its own.
 */
export function usePullRequestAgent(
  opened: PullRequestParams & { readonly besideChat?: true },
  pr: PullRequestDetail | null,
) {
  const { acting } = usePullRequestActingEnvironment(opened);
  const params = {
    ...opened,
    environmentId: acting.environmentId,
    projectId: acting.projectId,
  };
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const m = useMessages();
  const target = pullRequestTarget(params);
  const config = useAtomValue(serverEnvironment.configValueAtom(params.environmentId));
  const capabilities = config?.environment.capabilities;
  const supported = threadPullRequestLinkMode(capabilities) === "multiple";
  const parsed = pr ? sourceControlClients.parseChangeRequestUrl(pr.url)?.link : undefined;
  const relations = useAtomValue(
    pr && supported
      ? pullRequests.linkedThreads({
          ...target,
          input: { ...target.input, ...(parsed ? normalizeThreadPullRequestKey(parsed) : {}) },
        })
      : NO_THREADS,
  );
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const hidingAnywhere = useAtomValue(environmentThreadShells.anyEnvironmentHidingAtom);
  const loadedThreadRefs = useAtomValue(
    environmentThreadShells.environmentThreadRefsAtom(params.environmentId),
  );
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const threads = visibleLinkedThreads(
    AsyncResult.getOrElse(relations, () => null)?.threads ?? [],
    params.environmentId,
    loadedThreadRefs,
    hiddenKeys,
    hidingAnywhere,
  );
  const inPane = usePaneControls() !== null;
  const readingFindings = useRef(false);
  const readsHost = usePullRequestConnected(opened.environmentId);
  const connected = usePullRequestConnected(params.environmentId);
  const canOperate = useEnvironmentScope(params.environmentId, AuthOrchestrationOperateScope);
  const canCheckout = useEnvironmentScope(params.environmentId, AuthSourceControlWriteScope);
  const canAsk = !connected || canOperate;
  const canWatch = capabilities?.threadPullRequestWatch === true;
  const loading = connected && relations.waiting && threads.length === 0;
  const disabled = pr === null || loading;
  const actions = pr ? pullRequestAgentActions(pr, canWatch, m) : [];

  const threadRoute = (
    threadId: ThreadId,
    title: string | undefined,
    projectId: ProjectId | null | undefined,
  ) => ({
    environmentId: params.environmentId,
    threadId,
    title: title || mNow(msg("Untitled thread")),
    subtitle:
      projects.find(
        (project) => project.environmentId === params.environmentId && project.id === projectId,
      )?.title ?? mNow(msg("Project")),
  });
  const openThread = (thread: LinkedThread) =>
    navigation.push("Thread", threadRoute(thread.id, thread.title, thread.projectId));

  /** Says why, when a new thread for the pull request cannot be started here. */
  const canStartThread = () => {
    if (pr === null) return false;
    if (!connected || canCheckout) return true;
    alert(
      mNow(msg("Couldn't open a thread")),
      mNow(
        msg`Starting work from this ${select({ term: changeRequestTermKind(changeRequestTerm(pr.provider)) }, { mr: "MR", cr: "change request", other: "PR" })} requires source control write access.`,
      ),
    );
    return false;
  };

  const ask = async (thread: LinkedThread | undefined, task: PullRequestAgentTask) => {
    if (pr === null || !canAsk) return;
    const terminology = sourceControlClients.get(pr.provider).changeRequest;
    if (thread === undefined && !canStartThread()) return;
    await Promise.all([waitForComposerDraftsLoaded(), waitForReviewCommentsLoaded()]);
    const ref =
      thread === undefined
        ? {
            environmentId: params.environmentId,
            threadId: beginNewChatFromPullRequest({
              environmentId: params.environmentId,
              projectId: params.projectId,
              pullRequestReference: pr.url,
            }).threadId,
          }
        : { environmentId: params.environmentId, threadId: thread.id };
    const context = pullRequestComposerContext(
      {
        number: pr.number,
        title: pr.title,
        url: pr.url,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        state: pr.state,
        isDraft: pr.isDraft,
      },
      randomUUID(),
    );
    if (!addPullRequestContext(ref, context)) {
      alert(
        mNow(msg("Couldn't open a thread")),
        mNow(msg("Remove some context from this thread's draft, then try again.")),
      );
      return;
    }
    let request = "";
    if (task !== "ask") {
      const added = pullRequestTaskInComposer(
        readPendingReviewComments(ref).map((pending) => pending.record),
        context,
        pullRequestAgentRequest(task, terminology),
      );
      upsertReviewContexts(ref, added.records);
      request = added.request;
    }
    // What is typed there and not sent yet stays above the task.
    const { text } = readComposerDraft(`${ref.environmentId}:${ref.threadId}`);
    const prompt = appendPullRequestAgentPrompt(text, request);
    if (prompt !== text) queueComposerDraft(ref, prompt, "append");
    if (thread === undefined) navigation.push("NewChat");
    else openThread(thread);
  };

  /** Runs `task` in the picked thread (`"new"` for a new one), or the only one there is. */
  const start = (task: PullRequestAgentTask, threadId?: string) => {
    if (disabled) return;
    const thread = pullRequestAgentThread(threads, threadId);
    if (threadId && threadId !== "new" && !thread) return;
    if (task === "ask" && thread && (!canAsk || thread.archivedAt)) {
      openThread(thread);
      return;
    }
    if (!canAsk || actions.find((action) => action.task === task)?.disabled) return;
    void ask(thread?.archivedAt ? undefined : thread, task);
  };

  const chooseThread =
    threads.length > 1 || threads.some((thread) => thread.settled || thread.archivedAt);

  /** The thread the reader picks, `"new"` for a new one, or null when they pick none. */
  const pickThread = async (includeArchived: boolean) => {
    const options = [
      ...(canAsk ? [{ id: "new", title: mNow(msg("Start a new thread")) }] : []),
      ...threads
        .filter((thread) => includeArchived || !thread.archivedAt)
        .map((thread) => {
          const title = thread.title || mNow(msg("Untitled thread"));
          return {
            id: thread.id as string,
            title: thread.archivedAt
              ? mNow(msg`${{ title }} · Archived`)
              : thread.settled
                ? mNow(msg`${{ title }} · Settled`)
                : title,
          };
        }),
    ];
    const index = await chooseOption(
      mNow(msg("Open thread")),
      options.map((option) => ({ title: option.title, selected: false })),
    );
    return options[index]?.id ?? null;
  };

  const originThreadId = params.originThreadId;
  const canHandOff = pr !== null && canAsk && (originThreadId !== undefined || !loading);

  /**
   * Puts what `build` makes in a thread's composer: the thread the pull request was opened from,
   * else one the reader picks. Beside the chat it stays there; a full screen moves on to the
   * thread, after `leave` closes a sheet. False when nothing was sent.
   */
  const handOff = async (
    build: (inThisThread: boolean) => PullRequestHandoff | null,
    leave?: () => void,
  ): Promise<boolean> => {
    if (pr === null || !canHandOff) return false;
    const picked =
      originThreadId ??
      (chooseThread
        ? await pickThread(false)
        : (pullRequestAgentThread(threads)?.id ?? ("new" as const)));
    if (picked === null) return false;
    const isNew = picked === "new";
    const handoff = build(!isNew);
    if (handoff === null || (isNew && !canStartThread())) return false;
    const ref = {
      environmentId: params.environmentId,
      threadId: isNew
        ? beginNewChatFromPullRequest({
            environmentId: params.environmentId,
            projectId: params.projectId,
            pullRequestReference: pr.url,
          }).threadId
        : ThreadId.make(picked),
    };
    if (!(await addHandoffToComposer(ref, handoff))) {
      alert(
        mNow(msg("Couldn't add to the composer")),
        mNow(msg("Remove some context from this thread's draft, then try again.")),
      );
      return false;
    }
    if (originThreadId !== undefined && (inPane || params.besideChat)) {
      // The chip shows up in the chat alongside; a toast would cover that composer.
      impactHaptic();
      leave?.();
      return true;
    }
    const linked = threads.find((thread) => thread.id === picked);
    if (originThreadId !== undefined) {
      const shell = appAtomRegistry.get(environmentThreadShells.threadShellAtom(ref));
      navigation.popTo("Thread", threadRoute(ref.threadId, shell?.title, shell?.projectId));
    } else {
      leave?.();
      if (linked) openThread(linked);
      else navigation.push("NewChat");
    }
    return true;
  };

  /** Hands over the unresolved comments themselves, with the failing checks, to be fixed. */
  const fixFindings = async (pr: PullRequestDetail) => {
    if (!canHandOff || readingFindings.current) return;
    readingFindings.current = true;
    const activityAtom = pullRequests.activity(pullRequestTarget(opened));
    const held = appAtomRegistry.get(activityAtom);
    const activity = await executeAtomQuery(appAtomRegistry, activityAtom, {
      refresh:
        !held.waiting &&
        (held._tag === "Failure" ||
          (held._tag === "Success" &&
            Date.now() - held.timestamp >= PULL_REQUEST_ACTIVITY_STALE_TIME_MS)),
      reportFailure: false,
    });
    readingFindings.current = false;
    if (activity._tag !== "Success") {
      if (isAtomCommandInterrupted(activity)) return;
      alert(
        mNow(
          msg`Could not load ${select({ term: changeRequestTermKind(changeRequestTerm(pr.provider)) }, { mr: "merge request", cr: "change request", other: "pull request" })} activity`,
        ),
        formatQueryError(activity.cause),
      );
      return;
    }
    const { reviewThreads, comments, commentsTruncated } = activity.value;
    await handOff((inThisThread) =>
      buildFixFindingsHandoff({
        number: pr.number,
        title: pr.title,
        url: pr.url,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        state: pr.state,
        isDraft: pr.isDraft,
        reviewThreads,
        comments,
        checks: pr.checks,
        commentsTruncated,
        inThisThread,
      }),
    );
  };

  /** Asks which thread to run `task` in when there is a choice, as apps/mobile's submenu does. */
  const choose = async (task: PullRequestAgentTask) => {
    if (disabled) return;
    // Offline there are no comments to read; the plain prompt still waits in the composer.
    if (task === "feedback" && pr !== null && readsHost) return fixFindings(pr);
    if (!chooseThread) return start(task);
    const picked = await pickThread(task === "ask");
    if (picked !== null) start(task, picked);
  };

  return {
    threads,
    canAsk,
    canWatch,
    disabled,
    actions,
    chooseThread,
    start,
    choose,
    openThread,
    canHandOff,
    handOff,
  };
}
