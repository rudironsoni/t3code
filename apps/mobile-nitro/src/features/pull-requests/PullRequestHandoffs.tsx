import {
  buildPullRequestReferenceContext,
  makePullRequestCommentHandoffs,
  type PullRequestChatSubject,
  type PullRequestFinding,
} from "@t3tools/client-runtime/pull-request-handoff";
import type {
  PullRequestActivity,
  PullRequestCheck,
  PullRequestDetail,
} from "@t3tools/contracts/pullRequest";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";
import { msg } from "gt-i18n";
import { createContext, type ReactNode, useContext } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { usePullRequestAgent } from "./pullRequestAgent.ts";
import type { PullRequestParams } from "./pullRequestDiff.ts";

const { buildFixFindingHandoff, buildPullRequestCommentContext } =
  makePullRequestCommentHandoffs(markdownHtmlComments);

interface PullRequestHandoffs {
  /** Null until the remarks are loaded. */
  readonly addToChat: ((subject: PullRequestChatSubject) => void) | null;
  /** Null when the pull request is no longer open. */
  readonly fix: ((finding: PullRequestFinding) => void) | null;
}

const HandoffsContext = createContext<PullRequestHandoffs | null>(null);

/** Lets the remarks under it go to a thread's composer, to talk about or to fix. */
export function PullRequestHandoffsProvider(props: {
  readonly params: PullRequestParams;
  readonly pr: PullRequestDetail | null;
  readonly activity: PullRequestActivity | null;
  readonly children: ReactNode;
}) {
  const { pr, activity } = props;
  const { canHandOff, handOff } = usePullRequestAgent(props.params, pr);
  const value: PullRequestHandoffs | null =
    pr === null || !canHandOff
      ? null
      : {
          addToChat:
            activity === null
              ? null
              : (subject) =>
                  void handOff(() => {
                    const remark = buildPullRequestCommentContext(
                      {
                        number: pr.number,
                        url: pr.url,
                        reviewThreads: activity.reviewThreads,
                        reviewThreadsTruncated: activity.reviewThreadsTruncated,
                      },
                      subject,
                    );
                    return (
                      remark && {
                        prompt: "",
                        reviewComments: [buildPullRequestReferenceContext(pr), remark],
                      }
                    );
                  }),
          fix:
            pr.state === "open"
              ? (finding) =>
                  void handOff((inThisThread) =>
                    buildFixFindingHandoff({
                      number: pr.number,
                      title: pr.title,
                      url: pr.url,
                      headBranch: pr.headBranch,
                      baseBranch: pr.baseBranch,
                      state: pr.state,
                      isDraft: pr.isDraft,
                      finding,
                      inThisThread,
                    }),
                  )
              : null,
        };
  return <HandoffsContext.Provider value={value}>{props.children}</HandoffsContext.Provider>;
}

const ACTIONS_LAYOUT = { flexDirection: "row" as const, alignItems: "center" as const };
const ACTION_LAYOUT = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  gap: 4,
  height: 30,
  paddingLeft: 8,
  paddingRight: 8,
};

/** A small text button under a remark. */
export function RemarkAction(props: {
  readonly icon: string;
  readonly label: string;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={props.onPress} layout={ACTION_LAYOUT}>
      <Icon name={props.icon} size={13} color={theme.iconMuted} />
      <Text fontSize={12} fontWeight="medium" color={theme.secondary}>
        {props.label}
      </Text>
    </Pressable>
  );
}

/** Whether the remark buttons draw anything, so a footer can leave itself out. */
export function useCanHandOffRemarks(): boolean {
  return (useContext(HandoffsContext)?.addToChat ?? null) !== null;
}

/** "Add to chat", and "Fix" where there is something to fix, for one remark. */
export function RemarkHandoffActions(props: {
  readonly subject: PullRequestChatSubject;
  readonly fixable: boolean;
}) {
  const m = useMessages();
  const handoffs = useContext(HandoffsContext);
  const addToChat = handoffs?.addToChat ?? null;
  if (handoffs === null || addToChat === null) return null;
  const { fix } = handoffs;
  return (
    <View layout={ACTIONS_LAYOUT}>
      <RemarkAction
        icon="plus.bubble"
        label={m(msg("Add to chat"))}
        onPress={() => addToChat(props.subject)}
      />
      {props.fixable && fix !== null ? (
        <RemarkAction
          icon="wrench.and.screwdriver"
          label={m(msg({ context: "verb, fix a review finding" })`Fix`)}
          onPress={() => fix(props.subject)}
        />
      ) : null}
    </View>
  );
}

export const canFixCheck = (check: PullRequestCheck) =>
  check.status === "failure" || check.status === "cancelled";

/** "Fix" beside a check that failed. */
export function FixCheckAction(props: { readonly check: PullRequestCheck }) {
  const m = useMessages();
  const fix = useContext(HandoffsContext)?.fix ?? null;
  const { check } = props;
  if (fix === null) return null;
  return (
    <RemarkAction
      icon="wrench.and.screwdriver"
      label={m(msg({ context: "verb, fix a review finding" })`Fix`)}
      onPress={() => fix({ kind: "check", check })}
    />
  );
}
