import { pullRequestCommentPreview } from "@t3tools/client-runtime/pull-request-markdown";
import { useAtomValue } from "@effect/atom-react";
import { clearSubmittedReview } from "@t3tools/client-runtime/pull-request-review-drafts";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  pullRequestActionFailureHints,
  pullRequestActionFailureLabels,
  readableFailure,
} from "@t3tools/client-runtime/pull-request-action-copy";
import { canPerformPullRequestAction } from "@t3tools/client-runtime/pull-request-actions";
import { trimCommentBody } from "@t3tools/client-runtime/pull-request-handoff";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { PullRequestReviewVerdict } from "@t3tools/contracts/pullRequest";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, part, plural, select, type Msg } from "gt-i18n";
import { useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { commandError, formatQueryError, pullRequests } from "../../state/forge.ts";
import { usePullRequestReviewDraft } from "../../state/pullRequestReviewDrafts.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import { confirmAction, dismissKeyboard, showAlert } from "../../ui/uikit.ts";
import {
  changeRequestTerm,
  changeRequestTermKind,
  refreshPullRequest,
} from "./pullRequestActions.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import { reviewPositionLabel } from "./pullRequestDiffComments.ts";
import {
  PullRequestMarkdownField,
  usePullRequestMarkdownField,
} from "./PullRequestMarkdownField.tsx";
import { usePullRequestPermissions } from "./pullRequestPermissions.ts";
import { ErrorText, PrimaryButton } from "./PullRequestUI.tsx";

const VERDICTS = [
  { value: "comment", label: msg({ context: "review verdict" })`Comment` },
  { value: "approve", label: msg({ context: "review verdict" })`Approve` },
  { value: "request-changes", label: msg("Request changes") },
] as const satisfies ReadonlyArray<{ value: PullRequestReviewVerdict; label: string | Msg }>;

/** apps/mobile's PullRequestReviewSheet: submit a review with a verdict, or post one comment. */
export function PullRequestReviewScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["PullRequestReview"];
  const target = pullRequestTarget(params);
  const detailResult = useAtomValue(pullRequests.detail(target));
  const pr = AsyncResult.getOrElse(detailResult, () => null);
  const permissions = usePullRequestPermissions(params.environmentId, pr);
  const store = usePullRequestReviewDraft(params);
  const reviewing = params.mode === "review";
  const body = reviewing ? store.draft.summary : store.draft.comment;
  const setBody = (text: string) =>
    store.update((draft) =>
      reviewing ? { ...draft, summary: text } : { ...draft, comment: text },
    );
  const lineComments = store.draft.comments;
  const stale = pr !== null && lineComments.some((comment) => comment.headSha !== pr.headSha);
  const canSubmitComments = lineComments.length === 0 || permissions.canInlineComment;
  const reviewedHeadSha = params.reviewedHeadSha ?? pr?.headSha;
  const [requested, setRequested] = useState<PullRequestReviewVerdict>("comment");
  const offered = VERDICTS.filter((option) => permissions.verdicts.includes(option.value));
  const verdict = offered.find((option) => option.value === requested) ?? offered[0];
  // Forgejo requires a summary when requesting changes.
  const summaryRequired =
    verdict !== undefined && pr !== null
      ? sourceControlClients.get(pr.provider).reviewSummaryRequired(verdict.value)
      : false;
  const [submitting, setSubmitting] = useState<"submit" | "close" | "reopen" | null>(null);
  const busy = submitting !== null;
  const field = usePullRequestMarkdownField({
    environmentId: params.environmentId,
    projectId: params.projectId,
    pr,
    ownerKey: JSON.stringify([
      `pr-${params.mode}`,
      params.environmentId,
      params.projectId,
      params.repository,
      params.number,
    ]),
    label: reviewing ? m(msg("Summary")) : m(msg({ context: "noun, field label" })`Comment`),
    ready: store.ready,
    busy,
    text: body,
    onChangeText: setBody,
  });
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit =
    store.ready &&
    !field.blocksSubmission &&
    (reviewing
      ? !stale &&
        canSubmitComments &&
        verdict !== undefined &&
        (summaryRequired
          ? body.trim() !== ""
          : verdict.value === "approve" || body.trim() !== "" || lineComments.length > 0)
      : permissions.canComment && body.trim() !== "");
  const followUp =
    reviewing || pr === null || !permissions.canWrite
      ? null
      : canPerformPullRequestAction(pr, "close")
        ? ("close" as const)
        : canPerformPullRequestAction(pr, "reopen")
          ? ("reopen" as const)
          : null;
  const loadError =
    detailResult._tag === "Failure" && pr === null ? formatQueryError(detailResult.cause) : null;

  const submit = () => {
    if (pending.current) return;
    if (!canSubmit) {
      setError(m(msg("Add your feedback and check your permissions before submitting.")));
      return;
    }
    pending.current = true;
    dismissKeyboard();
    setSubmitting("submit");
    setError(null);
    const submitted = store.draft;
    void (
      reviewing && verdict
        ? runAtomCommand(
            appAtomRegistry,
            pullRequests.submitReview,
            {
              ...target,
              input: {
                ...target.input,
                ...(reviewedHeadSha ? { expectedHeadSha: reviewedHeadSha } : {}),
                verdict: verdict.value,
                body: submitted.summary,
                comments: submitted.comments.map(
                  ({ id: _id, headSha: _sha, code: _code, ...comment }) => comment,
                ),
              },
            },
            { reportFailure: false },
          )
        : runAtomCommand(
            appAtomRegistry,
            pullRequests.comment,
            { ...target, input: { ...target.input, body: submitted.comment } },
            { reportFailure: false },
          )
    ).then((result) => {
      pending.current = false;
      setSubmitting(null);
      const failure = commandError(result);
      if (failure !== null) {
        setError(failure);
        return;
      }
      let clearedText = false;
      store.update((current) => {
        const next = reviewing
          ? clearSubmittedReview(current, submitted)
          : { ...current, comment: current.comment === submitted.comment ? "" : current.comment };
        clearedText = reviewing
          ? current.summary !== "" && next.summary === ""
          : current.comment !== "" && next.comment === "";
        return next;
      });
      void store.flush();
      appAtomRegistry.refresh(pullRequests.detail(target));
      appAtomRegistry.refresh(pullRequests.activity(target));
      if (navigation.isFocused()) navigation.goBack();
      else if (clearedText) field.completions.reset();
    });
  };

  const submitWith = async (action: "close" | "reopen") => {
    if (pending.current || !canSubmit) return;
    pending.current = true;
    dismissKeyboard();
    const term = changeRequestTermKind(changeRequestTerm(pr?.provider));
    if (
      action === "close" &&
      !(await confirmAction({
        title: mNow(msg("Close with comment")),
        message: mNow(
          msg`Close this ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} without merging its changes?`,
        ),
        actionTitle: mNow(msg("Close with comment")),
        destructive: true,
      }))
    ) {
      pending.current = false;
      return;
    }
    setSubmitting(action);
    setError(null);
    const submitted = store.draft.comment;
    const posted = await runAtomCommand(
      appAtomRegistry,
      pullRequests.comment,
      { ...target, input: { ...target.input, body: trimCommentBody(submitted) } },
      { reportFailure: false },
    );
    const commentFailure = commandError(posted);
    if (commentFailure !== null) {
      pending.current = false;
      setSubmitting(null);
      setError(commentFailure);
      return;
    }
    // Cleared before the state changes, so a refused close can't post the comment twice.
    store.update((current) => ({
      ...current,
      comment: current.comment === submitted ? "" : current.comment,
    }));
    void store.flush();
    const changed = await runAtomCommand(
      appAtomRegistry,
      pullRequests.runAction,
      { ...target, input: { ...target.input, action } },
      { reportFailure: false },
    );
    pending.current = false;
    setSubmitting(null);
    refreshPullRequest(params);
    if (changed._tag !== "Success") {
      // Awaited because dismissing the sheet would take the alert with it.
      await showAlert(
        pullRequestActionFailureLabels(term, mNow)[action],
        readableFailure(
          isAtomCommandInterrupted(changed) ? undefined : squashAtomCommandFailure(changed),
          pullRequestActionFailureHints(term, mNow)[action],
        ),
      );
    }
    if (navigation.isFocused()) navigation.goBack();
  };

  const label =
    submitting === "submit"
      ? m(msg("Submitting…"))
      : reviewing
        ? verdict?.value === "approve"
          ? m(msg({ context: "review verdict" })`Approve`)
          : verdict?.value === "request-changes"
            ? m(msg("Request changes"))
            : m(msg("Submit review"))
        : m(msg("Post comment"));
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{
          text: reviewing ? m(msg("Submit review")) : m(msg("Add comment")),
          subtitle: `#${params.number} · ${
            reviewing && reviewedHeadSha
              ? m(msg`reviewing ${{ sha: reviewedHeadSha.slice(0, 7) }}`)
              : params.repository
          }`,
        }}
      />
      <ScrollPage
        lazy
        gap={12}
        paddingTop={16}
        paddingBottom={24}
        paddingHorizontal={16}
        background={theme.screen}
      >
        {reviewing && offered.length > 1 ? (
          <SegmentedControl
            key="verdict"
            compact
            options={offered.map((option) => ({ ...option, label: m(option.label) }))}
            selected={verdict?.value ?? "comment"}
            onSelect={(value) => {
              if (!busy) setRequested(value);
            }}
          />
        ) : null}
        <Text key="label" fontSize={12} color={theme.secondary} layout={{ paddingLeft: 16 }}>
          {reviewing ? m(msg("Summary")) : m(msg({ context: "noun, field label" })`Comment`)}
        </Text>
        <PullRequestMarkdownField
          key="input"
          field={field}
          placeholder={
            reviewing
              ? summaryRequired
                ? m(msg("Summary required to request changes…"))
                : m(msg("Summarize your review…"))
              : m(msg("Write a comment…"))
          }
          minHeight={144}
          maxHeight={320}
        />
        {reviewing && lineComments.length > 0 ? (
          <View key="comments" layout={{ gap: 8 }}>
            <Text fontSize={15} fontWeight="medium" color={theme.foreground}>
              {m(
                msg`${plural({ count: lineComments.length }, { one: part`${{ count: lineComments.length }} pending line comment`, other: part`${{ count: lineComments.length }} pending line comments` })}`,
              )}
            </Text>
            {lineComments.map((draft) => {
              const outdated = draft.headSha !== pr?.headSha;
              return (
                <Pressable
                  key={draft.id}
                  onPress={() => {
                    if (busy) return;
                    if (outdated)
                      navigation.replace("PullRequestDiff", {
                        ...params,
                        path: draft.path,
                        replacingDraftId: draft.id,
                      });
                    else
                      navigation.replace("PullRequestInlineComment", {
                        ...params,
                        ...draft,
                        draftId: draft.id,
                      });
                  }}
                  layout={{ padding: 16, gap: 4 }}
                  style={{ background: theme.groupedCard, cornerRadius: 20 }}
                >
                  <Text fontSize={12} color={theme.secondary} numberOfLines={1} iosRenderer="label">
                    {`${draft.path} · ${reviewPositionLabel(draft, m)}`}
                  </Text>
                  <Text fontSize={15} color={theme.foreground} numberOfLines={3}>
                    {pullRequestCommentPreview(draft.body)}
                  </Text>
                  <Text fontSize={11} color={theme.secondary}>
                    {outdated
                      ? m(msg("Branch changed · Tap to choose a new line"))
                      : m(msg("Tap to edit"))}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <PrimaryButton
          key="submit"
          label={label}
          enabled={canSubmit && !busy && pr !== null}
          onPress={submit}
        />
        {followUp === null ? null : (
          <PrimaryButton
            key="follow-up"
            tone="secondary"
            label={
              followUp === "close"
                ? submitting === "close"
                  ? m(msg("Closing..."))
                  : m(msg("Close with comment"))
                : submitting === "reopen"
                  ? m(msg("Reopening..."))
                  : m(msg("Reopen with comment"))
            }
            enabled={canSubmit && !busy}
            onPress={() => void submitWith(followUp)}
          />
        )}
        <ErrorText
          key="error"
          message={
            error ??
            (reviewing && stale
              ? m(
                  msg(
                    "The branch changed since you wrote a comment. Choose its current line before submitting.",
                  ),
                )
              : reviewing && !canSubmitComments
                ? m(
                    msg`You can no longer submit line comments on this ${select({ term: changeRequestTermKind(changeRequestTerm(pr?.provider)) }, { mr: "merge request", cr: "change request", other: "pull request" })}. Your drafts are kept here.`,
                  )
                : (loadError ?? store.error))
          }
        />
      </ScrollPage>
    </View>
  );
}
