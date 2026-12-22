import { useAtomValue } from "@effect/atom-react";
import { buildAddSelectionToAgentHandoff } from "@t3tools/client-runtime/pull-request-handoff";
import { reviewCommentContextLabel } from "@t3tools/client-runtime/review-comment-context";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, TextInput, type TextInputRef, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { formatQueryError, pullRequests } from "../../state/forge.ts";
import { useShortWindow } from "./useShortWindow.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { dismissKeyboard } from "../../ui/uikit.ts";
import { usePullRequestAgent } from "./pullRequestAgent.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import { ErrorText, PrimaryButton } from "./PullRequestUI.tsx";

// Module-level, so the field is focused when it mounts and not again on each render.
function focusOnMount(input: TextInputRef | null) {
  input?.focus();
}

/** A request about lines picked in the diff, sent with them to a thread's composer. */
export function PullRequestAskAgentScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const params = useRoute().params as DetailRoutes["PullRequestAskAgent"];
  const { comment } = params;
  const result = useAtomValue(pullRequests.detail(pullRequestTarget(params)));
  const pr = AsyncResult.getOrElse(result, () => null);
  const { canHandOff, handOff } = usePullRequestAgent(params, pr);
  const [request, setRequest] = useState("");
  const pending = useRef(false);

  const send = async () => {
    if (pr === null || pending.current) return;
    pending.current = true;
    dismissKeyboard();
    await handOff(
      () =>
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
      () => navigation.goBack(),
    );
    pending.current = false;
  };

  const short = useShortWindow();

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{
          text: m(msg("Ask agent about these lines")),
          subtitle: reviewCommentContextLabel(comment, m),
        }}
      />
      <ScrollPage
        lazy
        gap={12}
        paddingTop={short ? 8 : 16}
        paddingBottom={24}
        paddingHorizontal={16}
        background={theme.screen}
      >
        <View
          key="input"
          style={{ background: theme.groupedCard, cornerRadius: 20 }}
          layout={{ paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8 }}
        >
          <TextInput
            ref={focusOnMount}
            multiline
            defaultValue=""
            onTextChanged={(change) => setRequest(change.text)}
            placeholder={m(msg("What should the agent do with these lines?"))}
            layout={{ height: undefined, minHeight: short ? 40 : 88, maxHeight: short ? 88 : 240 }}
          />
        </View>
        <PrimaryButton
          key="send"
          label={m(msg("Add to composer"))}
          enabled={canHandOff && request.trim() !== ""}
          onPress={() => void send()}
        />
        <View
          key="snippet"
          style={{ background: theme.groupedCard, cornerRadius: 20 }}
          layout={{ padding: 16, gap: 8 }}
        >
          <Text fontSize={12} color={theme.secondary} numberOfLines={2}>
            {comment.filePath}
          </Text>
          <Text fontSize={12} color={theme.foreground} numberOfLines={12}>
            {comment.diff}
          </Text>
        </View>
        <ErrorText
          key="error"
          message={result._tag === "Failure" && pr === null ? formatQueryError(result.cause) : null}
        />
      </ScrollPage>
    </View>
  );
}
