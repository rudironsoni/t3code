import { useAtomValue } from "@effect/atom-react";
import { isPullRequestEditValueValid } from "@t3tools/client-runtime/pull-request-editing";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, select } from "gt-i18n";
import { useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, TextInput, type TextInputRef, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { commandError, formatQueryError, pullRequests } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useInputSaveLock } from "../../ui/useInputSaveLock.ts";
import { changeRequestTerm, changeRequestTermKind } from "./pullRequestActions.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import {
  PullRequestMarkdownField,
  usePullRequestMarkdownField,
} from "./PullRequestMarkdownField.tsx";
import { usePullRequestPermissions } from "./pullRequestPermissions.ts";
import { ErrorText, PrimaryButton } from "./PullRequestUI.tsx";

/** apps/mobile's PullRequestEditScreen: a pull request's title or description, or a comment. */
export function PullRequestEditScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["PullRequestEdit"];
  const target = pullRequestTarget(params);
  const detailResult = useAtomValue(pullRequests.detail(target));
  const pr = AsyncResult.getOrElse(detailResult, () => null);
  const permissions = usePullRequestPermissions(params.environmentId, pr);
  const canWrite = useAtomValue(
    (params.field === "comment" ? pullRequests.updateComment : pullRequests.update).permissionAtom(
      params.environmentId,
    ),
  );
  const original =
    params.field === "comment"
      ? params.comment.body
      : params.field === "title"
        ? (pr?.title ?? null)
        : (pr?.body ?? null);
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? original ?? "";
  const lock = useInputSaveLock();
  const busy = lock.saving;
  const [error, setError] = useState<string | null>(null);
  const titleInput = useRef<TextInputRef>(null);
  const title =
    params.field === "title"
      ? m(msg("Edit title"))
      : params.field === "body"
        ? m(msg("Edit description"))
        : m(msg("Edit comment"));
  const field = usePullRequestMarkdownField({
    environmentId: params.environmentId,
    projectId: params.projectId,
    pr,
    ownerKey: JSON.stringify([
      `pr-edit-${params.field}`,
      params.environmentId,
      params.projectId,
      params.repository,
      params.number,
      params.field === "comment" ? params.comment.id : null,
    ]),
    label: title,
    ready: original !== null,
    busy,
    lock,
    text: value,
    onChangeText: setDraft,
  });
  const allowed =
    params.field === "comment"
      ? permissions.canEditComment(params.comment)
      : permissions.canEditChangeRequest;
  // Name the first thing in the way, so the notice says what would actually fix it.
  const readOnlyReason =
    pr === null || allowed
      ? null
      : !permissions.connected
        ? m(msg("Reconnect to save changes."))
        : !canWrite
          ? m(msg("This device isn't allowed to change source control on this environment."))
          : params.field === "comment"
            ? m(msg("You can't edit this comment."))
            : m(
                msg`You can't edit this ${select({ term: changeRequestTermKind(changeRequestTerm(pr.provider)) }, { mr: "merge request", cr: "change request", other: "pull request" })}.`,
              );
  const unchanged = draft === null || draft === original;
  const invalid = !isPullRequestEditValueValid(params.field, value);
  const save = () => {
    if (!allowed || unchanged || invalid || field.blocksSubmission) return;
    const input = params.field === "title" ? titleInput : field.inputProps.ref;
    const text = lock.begin(input.current, value);
    if (text === null) return;
    setError(null);
    void (
      params.field === "comment"
        ? runAtomCommand(
            appAtomRegistry,
            pullRequests.updateComment,
            {
              ...target,
              input: {
                ...target.input,
                commentId: params.comment.id,
                kind: params.comment.kind,
                body: text,
              },
            },
            { reportFailure: false },
          )
        : runAtomCommand(
            appAtomRegistry,
            pullRequests.update,
            {
              ...target,
              input: {
                ...target.input,
                ...(params.field === "title" ? { title: text.trim() } : { body: text }),
              },
            },
            { reportFailure: false },
          )
    ).then((result) => {
      lock.end();
      const failure = commandError(result);
      if (failure !== null) {
        setError(failure);
        return;
      }
      if (params.field === "comment") appAtomRegistry.refresh(pullRequests.activity(target));
      else appAtomRegistry.refresh(pullRequests.detail(target));
      if (navigation.isFocused()) navigation.goBack();
    });
  };
  const loadError =
    detailResult._tag === "Failure" && pr === null ? formatQueryError(detailResult.cause) : null;
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: title, subtitle: `#${params.number} · ${params.repository}` }}
      />
      <ScrollPage
        lazy
        gap={12}
        paddingTop={16}
        paddingBottom={24}
        paddingHorizontal={16}
        background={theme.screen}
      >
        {params.field === "title" ? (
          <View
            key="input"
            style={{ background: theme.groupedCard, cornerRadius: 20 }}
            layout={{ paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8 }}
          >
            {original === null ? (
              <View layout={{ height: 44 }} />
            ) : (
              // Keyed so the host's copy fills the field once it loads.
              <TextInput
                key="loaded"
                ref={titleInput}
                {...lock.inputProps}
                onTextChanged={(change) => setDraft(change.text)}
                defaultValue={value}
                placeholder={m(msg({ context: "field placeholder" })`Title`)}
                layout={{ height: 44 }}
              />
            )}
          </View>
        ) : (
          <PullRequestMarkdownField
            key="input"
            field={field}
            placeholder={m(msg("Write in Markdown…"))}
            minHeight={192}
            maxHeight={420}
          />
        )}
        <PrimaryButton
          key="save"
          label={busy ? m(msg("Saving…")) : m(msg("Save"))}
          enabled={
            allowed &&
            !unchanged &&
            !invalid &&
            !field.blocksSubmission &&
            original !== null &&
            !busy
          }
          onPress={save}
        />
        {readOnlyReason === null ? null : (
          <Text key="readonly" fontSize={12} color={theme.secondary} numberOfLines={0}>
            {readOnlyReason}
          </Text>
        )}
        <ErrorText key="error" message={error ?? loadError} />
      </ScrollPage>
    </View>
  );
}
