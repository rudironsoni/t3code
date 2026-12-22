import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Dialog from "../../components/ui/Dialog";
import {
  useFocusEffect,
  useNavigation,
  usePreventRemove,
  type StaticScreenProps,
} from "@react-navigation/native";
import { T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import type { PullRequestReviewPosition } from "@t3tools/contracts/pullRequest";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { uuidv4 } from "../../lib/uuid";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { PullRequestMarkdownField, usePullRequestMarkdownDraft } from "./PullRequestMarkdownField";
import { PullRequestSheetContent, usePullRequestSheetIsShort } from "./PullRequestSheetContent";
import { usePullRequestReviewDraft } from "./usePullRequestReviewDraft";
import { clearReviewCommentTarget } from "../review/reviewCommentSelection";
import { reviewCommentLinesLabel } from "./pullRequestDiffComments";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import { usePullRequestPermissions } from "./usePullRequestPermissions";

export type InlineCommentParams = PullRequestParams & {
  readonly draftId?: string;
  readonly path: string;
  readonly oldPath?: string;
  readonly position: PullRequestReviewPosition;
  readonly startPosition?: PullRequestReviewPosition;
  readonly headSha: string;
  readonly code: string;
};
export function PullRequestInlineCommentScreen({ route }: StaticScreenProps<InlineCommentParams>) {
  const params = route.params;
  const navigation = useNavigation();
  const gt = useGT();
  const m = useMessages();
  const store = usePullRequestReviewDraft(params);
  const saved = store.draft.comments.find((draft) => draft.id === params.draftId);
  // A retry after a failed write must replace the comment the first try added.
  const [commentId] = useState(() => params.draftId ?? uuidv4());
  const [editedBody, setBody] = useState<string | null>(null);
  const body = editedBody ?? saved?.body ?? "";
  const detail = useEnvironmentQuery(composerPullRequests.detail(pullRequestTarget(params)));
  const { refresh: refreshDetail } = detail;
  useFocusEffect(refreshDetail);
  const permissions = usePullRequestPermissions(params, detail.data);
  const stale = detail.data && detail.data.headSha !== params.headSha;
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const short = usePullRequestSheetIsShort();
  const field = usePullRequestMarkdownDraft({
    params,
    pr: detail.data,
    ownerKey: JSON.stringify(["pr-line-comment", commentId]),
    label: gt`Review comment`,
    value: body,
    onChange: setBody,
    disabled: !store.ready || busy,
  });
  // Set once leaving is settled: the comment was saved or deleted, or its text given up.
  const leaving = useRef(false);
  usePreventRemove(body.trim() !== "" && body !== saved?.body, ({ data }) => {
    if (leaving.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (pending.current) return;
    Dialog.alert(gt`Discard comment?`, gt`Your unsaved changes will be lost.`, [
      { text: gt`Keep editing`, style: "cancel" },
      {
        text: gt({ context: "verb, discards a draft" })`Discard`,
        style: "destructive",
        onPress: () => {
          leaving.current = true;
          navigation.dispatch(data.action);
        },
      },
    ]);
  });
  const save = async () => {
    if (
      pending.current ||
      !store.ready ||
      !body.trim() ||
      field.blocksSubmission ||
      detail.isPending ||
      detail.error ||
      stale ||
      !permissions.canInlineComment
    )
      return;
    pending.current = true;
    setBusy(true);
    store.update((draft) => ({
      ...draft,
      comments: [
        ...draft.comments.filter((comment) => comment.id !== commentId),
        {
          id: commentId,
          path: params.path,
          ...(params.oldPath ? { oldPath: params.oldPath } : {}),
          position: params.position,
          ...(params.startPosition ? { startPosition: params.startPosition } : {}),
          headSha: params.headSha,
          code: params.code,
          body,
        },
      ],
    }));
    // flush resolves false when the write fails; the draft store's error field says why.
    const result = await settlePromise(() => store.flush());
    pending.current = false;
    setBusy(false);
    if (!AsyncResult.isSuccess(result) || !result.value) return;
    clearReviewCommentTarget();
    leaving.current = true;
    if (navigation.isFocused()) navigation.goBack();
  };
  return (
    <PullRequestSheetContent
      busy={busy}
      title={saved ? gt`Edit review comment` : gt`Review comment`}
      subtitle={`#${params.number} · ${reviewCommentLinesLabel(params, m)}`}
      confirm={{
        label: busy ? gt`Saving…` : gt`Save draft`,
        loading: busy,
        disabled:
          !store.ready ||
          !body.trim() ||
          field.blocksSubmission ||
          detail.isPending ||
          detail.error !== null ||
          Boolean(stale) ||
          !permissions.canInlineComment,
        onPress: () => void save(),
      }}
    >
      {short ? null : (
        <View className="gap-2 rounded-[20px] bg-grouped-card p-4">
          <Text className="font-mono text-xs text-foreground-muted">{params.path}</Text>
          <Text selectable className="font-mono text-xs">
            {params.code}
          </Text>
        </View>
      )}
      <PullRequestMarkdownField
        draft={field}
        params={params}
        pr={detail.data}
        autoFocus
        // Short sheets have no room for the lines above the field, so its label names the code.
        label={short ? params.code.trim() : gt({ context: "noun, field label" })`Comment`}
        accessibilityLabel={gt`Inline review comment`}
        placeholder={
          params.startPosition
            ? gt`Write feedback on these lines…`
            : gt`Write feedback on this line…`
        }
      />
      <Text className="text-xs text-foreground-muted">
        <T>Saved comments are private until you submit your review.</T>
      </Text>
      {stale ? (
        <Text className="text-sm text-danger-foreground">
          <T>The branch changed. Return to the current diff and select the line again.</T>
        </Text>
      ) : null}
      {store.error || detail.error ? (
        <Text className="text-sm text-danger-foreground">{store.error ?? detail.error}</Text>
      ) : null}
      {saved ? (
        <Button
          label={gt`Delete draft`}
          onPress={() =>
            Dialog.alert(gt`Delete this draft?`, gt`Your other review comments will be kept.`, [
              { text: gt`Cancel`, style: "cancel" },
              {
                text: gt`Delete`,
                style: "destructive",
                onPress: () => {
                  store.update((draft) => ({
                    ...draft,
                    comments: draft.comments.filter((comment) => comment.id !== saved.id),
                  }));
                  leaving.current = true;
                  navigation.goBack();
                },
              },
            ])
          }
        />
      ) : null}
    </PullRequestSheetContent>
  );
}
