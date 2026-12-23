import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import { visibleLinkedThreads } from "@t3tools/client-runtime/state/threads";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages, useGT, select } from "gt-react-native";
import {
  executeAtomQuery,
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { PULL_REQUEST_ACTIVITY_STALE_TIME_MS } from "@t3tools/client-runtime/state/pull-requests";
import * as Dialog from "../../components/ui/Dialog";
import {
  StackActions,
  useNavigation,
  useNavigationState,
  useRoute,
} from "@react-navigation/native";
import { threadPullRequestLinkMode } from "@t3tools/client-runtime/thread-pull-request-compatibility";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
} from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  PullRequestDetail,
  PullRequestLinkedThreadsResult,
} from "@t3tools/contracts/pullRequest";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import { normalizeThreadPullRequestKey } from "@t3tools/client-runtime/thread-pull-requests";
import {
  appendHandoffToComposer,
  makePullRequestCommentHandoffs,
  pullRequestTaskInComposer,
  type PullRequestHandoff,
} from "@t3tools/client-runtime/pull-request-handoff";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";
import * as Haptics from "expo-haptics";
import { use, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig, useQuietThreadShellSelector } from "../../state/entities";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useOpenThread, useReturnToThread } from "../threads/thread-inspector-navigation";
import { composerPullRequests } from "../../state/pull-requests";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { environmentThreadShells } from "../../state/threads";
import { useEnvironmentScope } from "../../state/session";
import {
  createNewTaskDraft,
  getComposerDraftSnapshot,
  insertComposerDraftContext,
  setComposerDraftText,
  updateComposerDraftSettings,
  waitForComposerDraftsLoaded,
} from "../../state/use-composer-drafts";
import { PullRequestPaneContext } from "./pullRequestPaneContext";
import { usePullRequestActingEnvironment } from "./usePullRequestActingEnvironment";
import { usePullRequestConnected } from "./usePullRequestConnected";
import {
  pullRequestTarget,
  type PullRequestOriginThread,
  type PullRequestParams,
} from "./usePullRequestDiff";
import {
  appendPullRequestAgentPrompt,
  pullRequestAgentRequest,
  pullRequestComposerContext,
  type PullRequestAgentTask,
} from "@t3tools/client-runtime/pull-request-agent-tasks";

const { buildFixFindingsHandoff } = makePullRequestCommentHandoffs(markdownHtmlComments);

type LinkedThread = PullRequestLinkedThreadsResult["threads"][number];

/**
 * The threads linked to a change request, and what puts it in one of their composers. Threads are
 * those of the environment chosen to act on it; the change request is read from its own.
 */
export function usePullRequestThreads(
  params: PullRequestParams,
  pr: PullRequestDetail | null,
  filePath?: string,
  /** `fromSheet` closes the sheet it is used in when it goes to a thread. */
  options?: { readonly fromSheet?: boolean },
) {
  const m = useMessages();
  const { acting } = usePullRequestActingEnvironment(params);
  const target = pullRequestTarget({
    ...params,
    environmentId: acting.environmentId,
    projectId: acting.projectId,
  });
  const config = useEnvironmentServerConfig(target.environmentId);
  const supported = threadPullRequestLinkMode(config?.environment.capabilities) === "multiple";
  const parsed = pr ? sourceControlClients.parseChangeRequestUrl(pr.url)?.link : undefined;
  const reference = {
    ...target,
    input: { ...target.input, ...(parsed ? normalizeThreadPullRequestKey(parsed) : {}) },
  };
  const key = JSON.stringify(reference);
  const route = useRoute();
  // The iOS synthetic workspace parent's focus differs from the visible detail's focus.
  const focused = useNavigationState((state) => state.routes[state.index]?.key === route.key);
  const relations = useEnvironmentQuery(
    pr && supported && focused ? composerPullRequests.linkedThreads(reference) : null,
  );
  const [lastRelations, setLastRelations] = useState({ key, data: relations.data });
  if (relations.data && (lastRelations.key !== key || relations.data !== lastRelations.data))
    setLastRelations({ key, data: relations.data });
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);
  const hidingAnywhere = useAtomValue(environmentThreadShells.anyEnvironmentHidingAtom);
  const loadedThreadRefs = useAtomValue(
    environmentThreadShells.environmentThreadRefsAtom(target.environmentId),
  );
  const linkedThreads = visibleLinkedThreads(
    (relations.data ?? (lastRelations.key === key ? lastRelations.data : null))?.threads ?? [],
    target.environmentId,
    loadedThreadRefs,
    hiddenKeys,
    hidingAnywhere,
  );
  const connected = usePullRequestConnected(target.environmentId);
  const readsHost = usePullRequestConnected(params.environmentId);
  const canOperate = useEnvironmentScope(target.environmentId, AuthOrchestrationOperateScope);
  const canAsk = !connected || canOperate;
  const canCheckout = useEnvironmentScope(target.environmentId, AuthSourceControlWriteScope);
  const navigation = useNavigation();
  const gt = useGT();
  const pending = useRef(false);
  const previousPrompts = useRef(new Map<string, string>());
  const openThreadOnTop = useOpenThread();
  const returnToThread = useReturnToThread();
  const { closeInspectorSheet } = useAdaptiveWorkspaceLayout();
  const openExistingThread = options?.fromSheet ? returnToThread : openThreadOnTop;
  const chat = use(PullRequestPaneContext)?.thread ?? null;
  const origin = chat ?? params.originThread ?? null;
  const originThreadId = origin === null ? null : ThreadId.make(origin.threadId);
  const originTitle = useQuietThreadShellSelector(
    origin === null || originThreadId === null
      ? null
      : { environmentId: EnvironmentId.make(origin.environmentId), threadId: originThreadId },
    (shell) => shell?.title,
  );
  const threads: ReadonlyArray<LinkedThread> =
    originThreadId === null
      ? linkedThreads
      : [
          {
            id: originThreadId,
            projectId: target.input.projectId,
            title:
              originTitle ??
              linkedThreads.find((thread) => thread.id === originThreadId)?.title ??
              gt`Untitled thread`,
            archivedAt: null,
          },
          ...linkedThreads.filter((thread) => thread.id !== originThreadId),
        ];
  const threadRef = (threadId: string): PullRequestOriginThread =>
    threadId === origin?.threadId ? origin : { environmentId: target.environmentId, threadId };
  const openThread = (thread: LinkedThread) => openExistingThread(threadRef(thread.id));
  const showChat = (thread: PullRequestOriginThread) => {
    // Beside its chat the composer is already on screen, so nothing moves.
    if (thread !== chat) openExistingThread(thread);
    if (thread !== origin) return;
    // The change request may have been opened from a sheet that still covers the chat.
    closeInspectorSheet();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    AccessibilityInfo.announceForAccessibility(gt`Added to chat`);
  };
  const openThreadRoute = (destination: ReactNavigation.RootParamList["Thread"]) => {
    navigation.dispatch(
      options?.fromSheet
        ? StackActions.replace("Thread", destination)
        : StackActions.push("Thread", destination),
    );
  };
  const [busy, setBusy] = useState(false);
  /** Fills the draft of `thread`, or of a new thread on the change request's branch, and shows it. */
  const fillDraft = async (
    thread: PullRequestOriginThread | null,
    fill: (draftKey: string, pr: PullRequestDetail) => void,
  ) => {
    if (!pr || (!canAsk && thread !== origin) || pending.current) return false;
    const terminology = sourceControlClients.get(pr.provider).changeRequest;
    pending.current = true;
    setBusy(true);
    const result = await settlePromise(async () => {
      if (connected && !thread && !canCheckout)
        throw new Error(
          gt`Starting work from this ${select(
            { term: changeRequestTermKind(terminology) },
            {
              mr: "MR",
              cr: "change request",
              other: "PR",
            },
          )} requires source control write access.`,
        );
      await waitForComposerDraftsLoaded();
      const draftKey = thread
        ? scopedThreadKey(EnvironmentId.make(thread.environmentId), ThreadId.make(thread.threadId))
        : createNewTaskDraft({
            environmentId: target.environmentId,
            projectId: target.input.projectId,
          });
      if (!thread)
        updateComposerDraftSettings(draftKey, {
          workspaceSelection: {
            mode: "worktree",
            branch: pr.headBranch,
            worktreePath: null,
            startFromOrigin: false,
            pullRequestReference: pr.url,
          },
        });
      fill(draftKey, pr);
      if (thread) showChat(thread);
      else
        openThreadRoute({
          draft: { draftId: draftKey, title: gt`Ask about #${{ number: pr.number }}` },
        });
    });
    pending.current = false;
    setBusy(false);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      Dialog.alert(
        thread !== null && thread === origin
          ? gt`Couldn't add to the chat`
          : gt`Couldn't open a thread`,
        cause instanceof Error ? (errorDisplayMessage(cause, m) ?? cause.message) : gt`Try again.`,
      );
      return false;
    }
    return true;
  };
  const draftFull = () =>
    new Error(gt`Remove some context from this thread's draft, then try again.`);
  /** Puts a handoff in the composer of `thread`, or of a new thread; true once it is there. */
  const handOff = (
    thread: PullRequestOriginThread | null,
    build: (pr: PullRequestDetail) => PullRequestHandoff,
  ) =>
    fillDraft(thread, (draftKey, pr) => {
      const draft = getComposerDraftSnapshot(draftKey);
      const next = appendHandoffToComposer(
        { text: draft.text, records: draft.context?.records ?? [] },
        build(pr),
      );
      if (
        !insertComposerDraftContext(
          draftKey,
          { text: next.text, context: { version: 1, records: [...next.records] } },
          { text: draft.text, start: 0, end: draft.text.length },
        )
      )
        throw draftFull();
    });
  /** Hands over the unresolved comments themselves, with the failing checks, to be fixed. */
  const fixFindings = async (thread: PullRequestOriginThread | null, pr: PullRequestDetail) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    const activityAtom = composerPullRequests.activity(pullRequestTarget(params));
    const held = appAtomRegistry.get(activityAtom);
    const activity = await executeAtomQuery(appAtomRegistry, activityAtom, {
      refresh:
        !held.waiting &&
        (held._tag === "Failure" ||
          (held._tag === "Success" &&
            Date.now() - held.timestamp >= PULL_REQUEST_ACTIVITY_STALE_TIME_MS)),
      reportFailure: false,
    });
    pending.current = false;
    setBusy(false);
    if (activity._tag !== "Success") {
      if (!isAtomCommandInterrupted(activity))
        Dialog.alert(
          gt`Could not load ${select(
            { term: changeRequestTermKind(sourceControlClients.get(pr.provider).changeRequest) },
            { mr: "merge request", cr: "change request", other: "pull request" },
          )} activity`,
          formatEnvironmentQueryError(activity.cause, m),
        );
      return false;
    }
    const { reviewThreads, comments, commentsTruncated } = activity.value;
    return handOff(thread, (pr) =>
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
        inThisThread: thread !== null,
      }),
    );
  };
  const ask = (picked?: LinkedThread, task: PullRequestAgentTask = "ask") => {
    const thread = picked ? threadRef(picked.id) : null;
    // Offline there are no comments to read; the plain prompt still waits in the composer.
    if (task === "feedback" && pr && readsHost) return fixFindings(thread, pr);
    return fillDraft(thread, (draftKey, pr) => {
      const terminology = sourceControlClients.get(pr.provider).changeRequest;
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
        uuidv4(),
        filePath,
      );
      const draft = getComposerDraftSnapshot(draftKey);
      const attached = draft.context?.records.some(
        (record) =>
          record.kind === "review-comment" &&
          "pullRequest" in record &&
          record.pullRequest?.url === pr.url &&
          record.filePath === context.filePath,
      );
      if (
        !attached &&
        !insertComposerDraftContext(
          draftKey,
          {
            text: `${formatComposerContextReference(context)} `,
            context: { version: 1, records: [context] },
          },
          { text: draft.text, start: draft.text.length, end: draft.text.length },
        )
      )
        throw draftFull();
      const attachedDraft = getComposerDraftSnapshot(draftKey);
      const added =
        task === "ask"
          ? { records: [], request: "" }
          : pullRequestTaskInComposer(
              attachedDraft.context?.records ?? [],
              context,
              pullRequestAgentRequest(task, terminology),
            );
      if (added.records.length > 0)
        insertComposerDraftContext(
          draftKey,
          { text: attachedDraft.text, context: { version: 1, records: [...added.records] } },
          { text: attachedDraft.text, start: 0, end: attachedDraft.text.length },
        );
      setComposerDraftText(
        draftKey,
        appendPullRequestAgentPrompt(
          getComposerDraftSnapshot(draftKey).text,
          added.request,
          previousPrompts.current.get(draftKey),
        ),
      );
      previousPrompts.current.set(draftKey, added.request);
    });
  };
  return {
    isPending: relations.isPending && linkedThreads.length === 0,
    /** Where the work can go: the chat the change request was opened from, then the linked threads. */
    threads,
    threadRef,
    canAsk,
    canWatch: config?.environment.capabilities.threadPullRequestWatch === true,
    busy,
    /** The thread the change request was opened from. */
    origin,
    ask,
    handOff,
    openThread,
  };
}
