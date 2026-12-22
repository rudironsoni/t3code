import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { useLayoutEffect, useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import { randomUUID } from "../../platform/native.ts";
import type { SheetSplitNavigationOptions } from "../../navigation/createSheetSplitNavigator.tsx";
import type { DetailRoutes } from "../../routes.ts";
import { formatQueryError, pullRequests } from "../../state/forge.ts";
import { usePullRequestReviewDraft } from "../../state/pullRequestReviewDrafts.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { confirmAlert } from "../../ui/uikit.ts";
import { useInputSaveLock } from "../../ui/useInputSaveLock.ts";
import { TextButton } from "../forge/ForgeUI.tsx";
import { useShortWindow } from "./useShortWindow.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import { reviewPositionLabel } from "./pullRequestDiffComments.ts";
import {
  PullRequestMarkdownField,
  usePullRequestMarkdownField,
} from "./PullRequestMarkdownField.tsx";
import { usePullRequestPermissions } from "./pullRequestPermissions.ts";
import { ErrorText, PrimaryButton } from "./PullRequestUI.tsx";

/** apps/mobile's PullRequestInlineCommentScreen: a comment on one or more lines, saved to the pending review. */
export function PullRequestInlineCommentScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["PullRequestInlineComment"];
  const store = usePullRequestReviewDraft(params);
  const saved = store.draft.comments.find((draft) => draft.id === params.draftId);
  // A retry after a failed write must replace the comment the first try added.
  const [commentId] = useState(() => params.draftId ?? randomUUID());
  const [editedBody, setBody] = useState<string | null>(null);
  const body = editedBody ?? saved?.body ?? "";
  const detailResult = useAtomValue(pullRequests.detail(pullRequestTarget(params)));
  const pr = AsyncResult.getOrElse(detailResult, () => null);
  const detailError =
    detailResult._tag === "Failure" && pr === null ? formatQueryError(detailResult.cause) : null;
  const permissions = usePullRequestPermissions(params.environmentId, pr);
  const stale = pr !== null && pr.headSha !== params.headSha;
  const lock = useInputSaveLock();
  const busy = lock.saving;
  // The keyboard covers the button there, so a phone held landscape can save from the bar too.
  const savesFromBar = useShortWindow();
  const field = usePullRequestMarkdownField({
    environmentId: params.environmentId,
    projectId: params.projectId,
    pr,
    ownerKey: JSON.stringify(["pr-line-comment", commentId]),
    label: m(msg("Review comment")),
    ready: store.ready,
    busy,
    lock,
    text: body,
    onChangeText: setBody,
  });
  const canSave =
    store.ready &&
    !field.blocksSubmission &&
    body.trim() !== "" &&
    pr !== null &&
    !stale &&
    permissions.canInlineComment &&
    !busy;

  // Set once leaving is settled: the comment was saved or deleted, or its text given up.
  const leaving = useRef(false);
  const hasUnsavedText = body.trim() !== "" && body !== saved?.body;
  useLayoutEffect(() => {
    if (!hasUnsavedText) return;
    const options: Pick<SheetSplitNavigationOptions, "blocksDismissal" | "onAndroidBackPress"> = {
      blocksDismissal: true,
      // The system's Back closes the sheet before React hears of it.
      onAndroidBackPress: () => navigation.goBack(),
    };
    navigation.setOptions(options);
    let asking = false;
    const unsubscribe = navigation.addListener("beforeRemove", (event) => {
      if (leaving.current) return;
      event.preventDefault();
      if (asking || busy) return;
      asking = true;
      void confirmAlert({
        title: mNow(msg("Discard comment?")),
        message: mNow(msg("Your unsaved changes will be lost.")),
        confirmTitle: mNow(msg({ context: "verb, discards a draft" })`Discard`),
        destructive: true,
      }).then((discard) => {
        asking = false;
        if (!discard) return;
        leaving.current = true;
        navigation.dispatch(event.data.action);
      });
    });
    return () => {
      unsubscribe();
      const cleared: typeof options = {
        blocksDismissal: undefined,
        onAndroidBackPress: undefined,
      };
      navigation.setOptions(cleared);
    };
  }, [busy, hasUnsavedText, navigation]);

  const save = async () => {
    if (!canSave) return;
    const text = lock.begin(field.inputProps.ref.current, body);
    if (text === null) return;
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
          body: text,
        },
      ],
    }));
    // false when the write failed; the store's error says why.
    const written = await store.flush();
    lock.end();
    if (!written) return;
    leaving.current = true;
    if (navigation.isFocused()) navigation.goBack();
  };

  const remove = async () => {
    if (saved === undefined) return;
    const confirmed = await confirmAlert({
      title: mNow(msg("Delete this draft?")),
      message: mNow(msg("Your other review comments will be kept.")),
      confirmTitle: mNow(msg("Delete")),
      destructive: true,
    });
    if (!confirmed) return;
    store.update((draft) => ({
      ...draft,
      comments: draft.comments.filter((comment) => comment.id !== saved.id),
    }));
    leaving.current = true;
    navigation.goBack();
  };

  const saveLabel = busy ? m(msg("Saving…")) : m(msg("Save draft"));
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        actions={
          savesFromBar && canSave
            ? {
                items: [{ id: "save", title: saveLabel, systemImage: "checkmark" }],
                onSelect: () => void save(),
              }
            : undefined
        }
        title={{
          text: saved ? m(msg("Edit review comment")) : m(msg("Review comment")),
          subtitle: `#${params.number} · ${reviewPositionLabel(params, m)}`,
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
        <View
          key="snippet"
          style={{ background: theme.groupedCard, cornerRadius: 20 }}
          layout={{ padding: 16, gap: 8 }}
        >
          <Text fontSize={12} color={theme.secondary} numberOfLines={2}>
            {params.path}
          </Text>
          <Text fontSize={12} color={theme.foreground} numberOfLines={0}>
            {params.code}
          </Text>
        </View>
        <PullRequestMarkdownField
          key="input"
          field={field}
          placeholder={
            params.startPosition
              ? m(msg("Write feedback on these lines…"))
              : m(msg("Write feedback on this line…"))
          }
          minHeight={128}
          maxHeight={320}
        />
        <Text key="hint" fontSize={12} color={theme.secondary} numberOfLines={0}>
          {m(msg("Saved comments are private until you submit your review."))}
        </Text>
        <PrimaryButton key="save" label={saveLabel} enabled={canSave} onPress={() => void save()} />
        {saved ? (
          <TextButton key="delete" label={m(msg("Delete draft"))} onPress={() => void remove()} />
        ) : null}
        <ErrorText
          key="error"
          message={
            stale
              ? m(msg("The branch changed. Return to the current diff and select the line again."))
              : (store.error ?? detailError)
          }
        />
      </ScrollPage>
    </View>
  );
}
