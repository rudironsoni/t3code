import type { StaticScreenProps } from "@react-navigation/native";
import { buildAddSelectionToAgentHandoff } from "@t3tools/client-runtime/pull-request-handoff";
import type { ReviewCommentContext } from "@t3tools/client-runtime/review-comment-context";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";

import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { clearReviewCommentTarget, reviewCommentRangeText } from "../review/reviewCommentSelection";
import { pullRequestAgentSubactions, pullRequestAgentThreadActions } from "./pullRequestAgentTasks";
import { PullRequestSheetContent, usePullRequestSheetIsShort } from "./PullRequestSheetContent";
import { pullRequestTarget, type PullRequestParams } from "./usePullRequestDiff";
import {
  pullRequestHandoffDestination,
  usePullRequestHandoffs,
  type PullRequestHandoffDestination,
} from "./usePullRequestHandoffs";

/** Asks an agent about the diff lines in `comment`; the request is written here and sent from the chat. */
export type AskAgentParams = PullRequestParams & { readonly comment: ReviewCommentContext };

export function PullRequestAskAgentScreen({ route }: StaticScreenProps<AskAgentParams>) {
  const { comment, ...params } = route.params;
  const gt = useGT();
  const m = useMessages();
  const short = usePullRequestSheetIsShort();
  const detail = useEnvironmentQuery(composerPullRequests.detail(pullRequestTarget(params)));
  const agent = usePullRequestHandoffs(params, detail.data, { fromSheet: true });
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const disabled = busy || !agent.available || !request.trim();
  const submit = async (destination: PullRequestHandoffDestination) => {
    if (disabled) return;
    setBusy(true);
    const added = await agent.send(destination, (pr) =>
      buildAddSelectionToAgentHandoff({
        number: pr.number,
        title: pr.title,
        url: pr.url,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        state: pr.state,
        isDraft: pr.isDraft,
        comment,
        request,
      }),
    );
    setBusy(false);
    if (added) clearReviewCommentTarget();
  };
  const choose = agent.origin === null && agent.threads.length > 0;
  const confirm = {
    label: gt`Add to chat`,
    loading: busy,
    disabled,
    onPress: () => void submit(agent.origin === null ? "new" : "origin"),
  };
  return (
    <PullRequestSheetContent
      busy={busy}
      title={gt`Ask agent`}
      subtitle={`#${params.number} · ${reviewCommentRangeText(comment.rangeLabel, m)}`}
      confirm={choose ? undefined : confirm}
      footer={
        !choose ? undefined : disabled ? (
          <Button fullWidth tone="contrast" {...confirm} />
        ) : (
          <Menu
            title={gt`Open thread`}
            actions={pullRequestAgentSubactions(
              pullRequestAgentThreadActions(agent.threads, "chat", agent.canAsk, m),
              Platform.OS === "android",
              m,
            )}
            onPressAction={({ nativeEvent }) =>
              void submit(pullRequestHandoffDestination(agent, nativeEvent.event))
            }
          >
            <View pointerEvents="none">
              <Button fullWidth tone="contrast" {...confirm} />
            </View>
          </Menu>
        )
      }
    >
      <View className={cn("gap-2 rounded-[20px] bg-grouped-card px-4", short ? "py-2" : "py-4")}>
        <Text className="font-mono text-xs text-foreground-muted">{comment.filePath}</Text>
        {short ? null : (
          <Text selectable className="font-mono text-xs" numberOfLines={8}>
            {comment.diff}
          </Text>
        )}
      </View>
      <TextInput
        multiline
        autoFocus
        editable={!busy}
        accessibilityLabel={gt`Request about these lines`}
        placeholder={gt`Ask about these lines, or say what to change…`}
        placeholderTextColorClassName="accent-foreground-muted"
        maxLength={1000}
        value={request}
        onChangeText={setRequest}
        className="min-h-24 border-0 rounded-[20px] bg-grouped-card p-4 text-base text-foreground"
        style={{ textAlignVertical: "top" }}
      />
      {detail.error ? <Text className="text-sm text-danger-foreground">{detail.error}</Text> : null}
    </PullRequestSheetContent>
  );
}
