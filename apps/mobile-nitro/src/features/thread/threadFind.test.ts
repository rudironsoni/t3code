import { MessageId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import {
  buildThreadFeed,
  deriveThreadFeedPresentation,
} from "@t3tools/client-runtime/work-log/thread-feed";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { resolveThreadFindTarget } from "./threadFind.logic.ts";

const threadId = ThreadId.make("thread-1");
const runId = RunId.make("run-1");

function item(id: string, ordinal: number) {
  const timestamp = DateTime.makeUnsafe(`2026-06-20T00:00:0${ordinal}.000Z`);
  return {
    id: TurnItemId.make(id),
    threadId,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: timestamp,
    completedAt: timestamp,
    updatedAt: timestamp,
  };
}

const items: OrchestrationV2TurnItem[] = [
  {
    ...item("item-user", 0),
    type: "user_message",
    messageId: MessageId.make("message-user"),
    createdBy: "user",
    creationSource: "mobile",
    inputIntent: "turn_start",
    text: "Run checks",
    attachments: [],
  },
  {
    ...item("item-progress", 1),
    type: "assistant_message",
    messageId: MessageId.make("message-progress"),
    text: "Checking first",
    streaming: false,
  },
  {
    ...item("item-command", 2),
    type: "command_execution",
    input: "vp check",
    output: "ok",
    exitCode: 0,
  },
  {
    ...item("item-answer", 3),
    type: "assistant_message",
    messageId: MessageId.make("message-answer"),
    text: "Done",
    streaming: false,
  },
];

const feed = buildThreadFeed(
  items.map((value, position) => ({
    position,
    visibility: "local" as const,
    sourceThreadId: threadId,
    sourceItemId: value.id,
    item: value,
  })),
);
const present = (expandedRuns: ReadonlySet<RunId>) =>
  deriveThreadFeedPresentation(feed, null, expandedRuns, new Set());

describe("resolveThreadFindTarget", () => {
  it("lands on a shown message", () => {
    const target = resolveThreadFindTarget(
      feed,
      present(new Set()),
      "message-answer",
      null,
      new Set(),
    );
    expect(target).toMatchObject({ kind: "row", entry: { id: "message-answer" } });
  });

  it("opens the collapsed run that holds a match, then lands on it", () => {
    const collapsed = present(new Set());
    expect(resolveThreadFindTarget(feed, collapsed, "message-progress", null, new Set())).toEqual({
      kind: "fold",
      runId,
      deferredWorkItemIds: undefined,
    });
    const expanded = new Set([runId]);
    expect(
      resolveThreadFindTarget(feed, present(expanded), "message-progress", null, expanded),
    ).toMatchObject({ kind: "row", entry: { id: "message-progress" } });
  });

  it("asks for older history when the match is not loaded", () => {
    expect(
      resolveThreadFindTarget(feed, present(new Set()), "message-older", null, new Set()),
    ).toEqual({ kind: "history" });
  });
});
