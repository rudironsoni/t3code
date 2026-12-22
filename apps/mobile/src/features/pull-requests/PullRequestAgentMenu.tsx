import type { PullRequestChatSubject } from "@t3tools/client-runtime/pull-request-handoff";
import { useGT, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { pullRequestAgentSubactions, pullRequestAgentThreadActions } from "./pullRequestAgentTasks";
import {
  pullRequestHandoffDestination,
  type PullRequestHandoffDestination,
  type PullRequestHandoffs,
} from "./usePullRequestHandoffs";

interface HandoffAction {
  readonly id: "chat" | "fix";
  readonly title: string;
  readonly icon: AppSymbolName & string;
  readonly run: (destination: PullRequestHandoffDestination) => void;
}

/**
 * Actions that end in an agent's composer. Opened from a thread they go to its chat; otherwise each
 * one offers the threads linked to the change request, or a new one.
 */
export function PullRequestHandoffMenu(props: {
  readonly agent: PullRequestHandoffs;
  readonly actions: ReadonlyArray<HandoffAction>;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const { agent } = props;
  if (!agent.available) return null;
  const choose = agent.origin === null && agent.threads.length > 0;
  return (
    <Menu
      accessibilityLabel={gt`AI helpers`}
      actions={props.actions.map((action) => ({
        id: action.id,
        title: action.title,
        image: action.icon,
        ...(choose
          ? {
              subactions: pullRequestAgentSubactions(
                pullRequestAgentThreadActions(agent.threads, action.id, agent.canAsk, m),
                Platform.OS === "android",
                m,
              ),
            }
          : {}),
      }))}
      onPressAction={({ nativeEvent }) => {
        const [id] = nativeEvent.event.split(":");
        props.actions
          .find((action) => action.id === id)
          ?.run(pullRequestHandoffDestination(agent, nativeEvent.event));
      }}
    >
      {props.children}
    </Menu>
  );
}

/** One tap that ends in an agent's composer, asking for a thread only when there is a choice. */
export function PullRequestHandoffPress(props: {
  readonly agent: PullRequestHandoffs;
  readonly kind: HandoffAction["id"];
  readonly accessibilityLabel: string;
  readonly className: string;
  readonly run: (destination: PullRequestHandoffDestination) => void;
  readonly children: ReactNode;
}) {
  const m = useMessages();
  const { agent } = props;
  const choose = agent.origin === null && agent.threads.length > 0;
  const control = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: agent.busy }}
      disabled={agent.busy}
      onPress={choose ? undefined : () => props.run(agent.origin === null ? "new" : "origin")}
      className={`${props.className} active:opacity-70`}
    >
      {props.children}
    </Pressable>
  );
  if (!choose || agent.busy) return control;
  return (
    <Menu
      title={props.accessibilityLabel}
      actions={pullRequestAgentSubactions(
        pullRequestAgentThreadActions(agent.threads, props.kind, agent.canAsk, m),
        Platform.OS === "android",
        m,
      )}
      onPressAction={({ nativeEvent }) =>
        props.run(pullRequestHandoffDestination(agent, nativeEvent.event))
      }
    >
      {control}
    </Menu>
  );
}

/** What an agent can do with a comment or a whole conversation. */
export function PullRequestAgentMenu(props: {
  readonly agent: PullRequestHandoffs;
  readonly subject: PullRequestChatSubject;
  readonly canFix: boolean;
}) {
  const gt = useGT();
  const { agent, subject } = props;
  return (
    <PullRequestHandoffMenu
      agent={agent}
      actions={[
        {
          id: "chat",
          title: gt`Add to chat`,
          icon: "plus.bubble",
          run: (destination) => void agent.addToChat(destination, subject),
        },
        ...(props.canFix
          ? [
              {
                id: "fix" as const,
                title: gt({ context: "verb, have an agent fix a review comment" })`Fix`,
                icon: "wrench.and.screwdriver" as const,
                run: (destination: PullRequestHandoffDestination) =>
                  void agent.fix(destination, subject),
              },
            ]
          : []),
      ]}
    >
      <View className="size-8 items-center justify-center rounded-full">
        <SymbolView name="ellipsis.bubble" size={15} tintColorClassName="accent-icon-muted" />
      </View>
    </PullRequestHandoffMenu>
  );
}
