import { pullRequestCommentPreview } from "@t3tools/client-runtime/pull-request-markdown";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useAtomRefresh } from "@effect/atom-react";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { changeRequestTermKind } from "../../lib/changeRequestTerm";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { PullRequestReviewVerdict } from "@t3tools/contracts/pullRequest";
import { msg, T, useGT, useMessages, plural, part, select } from "gt-react-native";
import { useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { Pressable, View } from "react-native";
import {
  clearSubmittedReview,
  pullRequestReviewKey,
} from "@t3tools/client-runtime/pull-request-review-drafts";
import {
  pullRequestActionFailureHints,
  pullRequestActionFailureLabels,
  readableFailure,
} from "@t3tools/client-runtime/pull-request-action-copy";
import { usePullRequestReviewDraft } from "./usePullRequestReviewDraft";
import { reviewCommentLinesLabel } from "./pullRequestDiffComments";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { PullRequestSheetContent as SheetContent } from "./PullRequestSheetContent";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { openPullRequestPaneFile } from "./pullRequestPaneContext";
import { usePullRequestPermissions } from "./usePullRequestPermissions";
import { PullRequestMarkdownField, usePullRequestMarkdownDraft } from "./PullRequestMarkdownField";
import { usePullRequestAction } from "./usePullRequestAction";

function useActionSubmission(params: PullRequestParams) {
  const resolveMessage = useMessages();
  const navigation = useNavigation();
  const gt = useGT();
  const refreshDetail = useAtomRefresh(composerPullRequests.detail(pullRequestTarget(params)));
  const refreshActivity = useAtomRefresh(composerPullRequests.activity(pullRequestTarget(params)));
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (operation: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    const result = await settlePromise(async () => {
      await operation();
      refreshDetail();
      refreshActivity();
      if (navigation.isFocused()) navigation.goBack();
    });
    pending.current = false;
    setBusy(false);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      setError(
        cause instanceof Error
          ? (errorDisplayMessage(cause, resolveMessage) ?? cause.message)
          : gt`The provider could not complete this action. Try again.`,
      );
    }
  };
  return { busy, error, submit };
}

const VERDICTS = [
  { value: "comment", title: msg({ context: "review verdict" })`Comment` },
  { value: "approve", title: msg({ context: "review verdict" })`Approve` },
  {
    value: "request-changes",
    title: msg("Request changes"),
  },
] as const;

export function PullRequestReviewSheet({
  route,
}: StaticScreenProps<
  PullRequestParams & {
    readonly mode: "review" | "comment";
    /** The head the opening screen showed; this sheet's own read can run ahead of it. */
    readonly reviewedHeadSha?: string | undefined;
  }
>) {
  const params = route.params;
  const gt = useGT();
  const m = useMessages();
  const target = pullRequestTarget(params);
  const result = useEnvironmentQuery(composerPullRequests.detail(target));
  const { refresh: refreshDetail } = result;
  useFocusEffect(refreshDetail);
  const permissions = usePullRequestPermissions(params, result.data);
  const submission = useActionSubmission(params);
  const review = useAtomCommand(composerPullRequests.submitReview, { reportFailure: false });
  const comment = useAtomCommand(composerPullRequests.comment, { reportFailure: false });
  const runAction = useAtomCommand(composerPullRequests.runAction, { reportFailure: false });
  const navigation = useNavigation();
  const store = usePullRequestReviewDraft(params);
  const body = params.mode === "review" ? store.draft.summary : store.draft.comment;
  const setBody = (body: string) =>
    store.update((draft) => ({
      ...draft,
      ...(params.mode === "review" ? { summary: body } : { comment: body }),
    }));
  const draft = usePullRequestMarkdownDraft({
    params,
    pr: result.data,
    ownerKey: `pull-request-${params.mode}:${pullRequestReviewKey(params)}`,
    label: `#${params.number} · ${params.mode === "review" ? gt`Review summary` : gt({ context: "noun, field label" })`Comment`}`,
    value: body,
    onChange: setBody,
    disabled: !store.ready || submission.busy,
  });
  const reviewedHeadSha = params.reviewedHeadSha ?? result.data?.headSha;
  const stale = store.draft.comments.some((comment) => comment.headSha !== result.data?.headSha);
  const [requestedVerdict, setRequestedVerdict] = useState<PullRequestReviewVerdict>("comment");
  const offered = VERDICTS.filter((option) => permissions.verdicts.includes(option.value));
  const verdict = offered.find((option) => option.value === requestedVerdict) ?? offered[0];
  const reviewing = params.mode === "review";
  const canSubmitComments = !store.draft.comments.length || permissions.canInlineComment;
  // Forgejo requires a summary when requesting changes, even with inline comments.
  const summaryRequired =
    verdict !== undefined && result.data
      ? sourceControlClients.get(result.data.provider).reviewSummaryRequired(verdict.value)
      : false;
  const canSubmit =
    store.ready &&
    !draft.blocksSubmission &&
    (!reviewing || (!stale && canSubmitComments)) &&
    (reviewing
      ? verdict !== undefined &&
        (summaryRequired
          ? body.trim().length > 0
          : verdict.value === "approve" ||
            body.trim().length > 0 ||
            store.draft.comments.length > 0)
      : permissions.canComment && body.trim().length > 0);
  const action = usePullRequestAction(params, result.data);
  const followUp = reviewing
    ? null
    : action.available("close")
      ? "close"
      : action.available("reopen")
        ? "reopen"
        : null;
  const [submittingAction, setSubmittingAction] = useState<"close" | "reopen" | null>(null);
  const term = changeRequestTermKind(sourceControlClients.get(result.data?.provider).changeRequest);
  /** Posts the comment, then closes or reopens; the comment stands if that second step fails. */
  const performWithAction = async (next: "close" | "reopen") => {
    setSubmittingAction(next);
    await submission.submit(async () => {
      if (!canSubmit)
        throw new Error(gt`Add your feedback and check your permissions before submitting.`);
      const submitted = store.draft.comment;
      const posted = await comment({ ...target, input: { ...target.input, body } });
      if (posted._tag === "Failure") throw squashAtomCommandFailure(posted);
      store.update((current) => ({
        ...current,
        comment: current.comment === submitted ? "" : current.comment,
      }));
      await store.flush();
      const changed = await runAction({ ...target, input: { ...target.input, action: next } });
      if (changed._tag === "Failure")
        Dialog.alert(
          pullRequestActionFailureLabels(term, m)[next],
          readableFailure(
            isAtomCommandInterrupted(changed) ? undefined : squashAtomCommandFailure(changed),
            pullRequestActionFailureHints(term, m)[next],
          ),
        );
    });
    setSubmittingAction(null);
  };
  const confirming = useRef(false);
  const pressFollowUp = () => {
    if (followUp !== "close") {
      if (followUp) void performWithAction(followUp);
      return;
    }
    if (confirming.current) return;
    confirming.current = true;
    void Dialog.confirm({
      title: gt`Close with comment`,
      message: gt`Close this ${select(
        { term },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )} without merging its changes?`,
      confirmText: gt`Close with comment`,
      destructive: true,
      onCancel: () => {
        confirming.current = false;
      },
      onConfirm: () => {
        confirming.current = false;
        void performWithAction("close");
      },
    });
  };
  const perform = () =>
    submission.submit(async () => {
      if (!canSubmit)
        throw new Error(gt`Add your feedback and check your permissions before submitting.`);
      const submitted = store.draft;
      const response =
        reviewing && verdict
          ? await review({
              ...target,
              input: {
                ...target.input,
                ...(reviewedHeadSha ? { expectedHeadSha: reviewedHeadSha } : {}),
                verdict: verdict.value,
                body,
                comments: submitted.comments.map(
                  ({ id: _id, headSha: _sha, code: _code, ...comment }) => comment,
                ),
              },
            })
          : await comment({ ...target, input: { ...target.input, body } });
      if (response._tag === "Failure") throw squashAtomCommandFailure(response);
      store.update((current) =>
        reviewing
          ? clearSubmittedReview(current, submitted)
          : { ...current, comment: current.comment === submitted.comment ? "" : current.comment },
      );
      await store.flush();
    });
  return (
    <SheetContent
      title={reviewing ? gt`Submit review` : gt`Add comment`}
      subtitle={`#${params.number} · ${
        reviewing && reviewedHeadSha
          ? gt`reviewing ${{ sha: reviewedHeadSha.slice(0, 7) }}`
          : params.repository
      }`}
      busy={submission.busy}
      footer={
        followUp || submittingAction ? (
          <Button
            fullWidth
            tone={(submittingAction ?? followUp) === "close" ? "danger" : "secondary"}
            label={
              submittingAction === "close"
                ? gt`Closing...`
                : submittingAction === "reopen"
                  ? gt`Reopening...`
                  : followUp === "close"
                    ? gt`Close with comment`
                    : gt`Reopen with comment`
            }
            loading={submittingAction !== null}
            disabled={!canSubmit || submission.busy || result.isPending || result.error !== null}
            onPress={pressFollowUp}
          />
        ) : undefined
      }
      confirm={{
        label:
          submission.busy && !submittingAction
            ? gt`Submitting…`
            : reviewing
              ? verdict?.value === "approve"
                ? gt({ context: "review verdict" })`Approve`
                : verdict?.value === "request-changes"
                  ? gt`Request changes`
                  : gt`Submit review`
              : gt`Post comment`,
        loading: submission.busy && !submittingAction,
        disabled: !canSubmit || submission.busy || result.isPending || result.error !== null,
        onPress: () => void perform(),
      }}
    >
      {reviewing && offered.length > 1 ? (
        <SegmentedControl
          options={offered.map((option) => ({ value: option.value, label: m(option.title) }))}
          selected={verdict?.value ?? "comment"}
          onSelect={(value) => {
            if (!submission.busy) setRequestedVerdict(value);
          }}
          size="compact"
        />
      ) : null}
      <PullRequestMarkdownField
        draft={draft}
        params={params}
        pr={result.data}
        label={reviewing ? gt`Summary` : gt({ context: "noun, field label" })`Comment`}
        accessibilityLabel={
          reviewing ? gt`Review summary` : gt({ context: "noun, field label" })`Comment`
        }
        placeholder={
          reviewing
            ? summaryRequired
              ? gt`Summary required to request changes…`
              : gt`Summarize your review…`
            : gt`Write a comment…`
        }
      />
      {reviewing && store.draft.comments.length ? (
        <View className="gap-2">
          <Text className="text-sm font-t3-medium">
            {gt`${plural(
              { count: store.draft.comments.length },
              {
                one: part`${{ count: store.draft.comments.length }} pending line comment`,
                other: part`${{ count: store.draft.comments.length }} pending line comments`,
              },
            )}`}
          </Text>
          {store.draft.comments.map((draft) => (
            <Pressable
              key={draft.id}
              accessibilityRole="button"
              disabled={submission.busy}
              onPress={() => {
                const outdated = draft.headSha !== result.data?.headSha;
                if (outdated) {
                  const file = { ...params, path: draft.path, replacingDraftId: draft.id };
                  if (openPullRequestPaneFile(navigation.getState()?.routes.at(-2)?.key, file))
                    navigation.goBack();
                  else navigation.dispatch(StackActions.replace("PullRequestFile", file));
                } else
                  navigation.dispatch(
                    StackActions.replace("PullRequestInlineComment", {
                      ...params,
                      ...draft,
                      draftId: draft.id,
                    }),
                  );
              }}
              className="gap-1 rounded-[20px] bg-grouped-card p-4"
            >
              <Text className="font-mono text-xs text-foreground-muted">
                {draft.path} · {reviewCommentLinesLabel(draft, m)}
              </Text>
              <Text numberOfLines={3} className="text-sm">
                {pullRequestCommentPreview(draft.body)}
              </Text>
              <Text className="text-2xs text-foreground-muted">
                {draft.headSha !== result.data?.headSha
                  ? gt`Branch changed · Tap to choose a new line`
                  : gt`Tap to edit`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {reviewing && stale ? (
        <Text className="text-sm text-danger-foreground">
          <T>
            The branch changed since you wrote a comment. Choose its current line before submitting.
          </T>
        </Text>
      ) : null}
      {reviewing && !canSubmitComments ? (
        <Text className="text-sm text-danger-foreground">
          {gt`You can no longer submit line comments on this ${select(
            {
              term: changeRequestTermKind(
                sourceControlClients.get(result.data?.provider).changeRequest,
              ),
            },
            {
              mr: "merge request",
              cr: "change request",
              other: "pull request",
            },
          )}. Your drafts are kept here.`}
        </Text>
      ) : null}
      {submission.error || result.error || store.error ? (
        <Text selectable className="text-sm text-danger-foreground">
          {submission.error ?? result.error ?? store.error}
        </Text>
      ) : null}
    </SheetContent>
  );
}
