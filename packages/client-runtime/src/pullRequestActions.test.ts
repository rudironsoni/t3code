import type { PullRequestAction } from "@t3tools/contracts/pullRequest";
import { mSource } from "gt-i18n";
import { describe, expect, it } from "vite-plus/test";

import {
  canPerformPullRequestAction,
  type PullRequestActionSubject,
} from "./pullRequestActions.ts";
import {
  closePullRequestBatch,
  confirmedPullRequestMergeMethod,
} from "./pullRequestListActions.ts";

const ACTIONS: ReadonlyArray<PullRequestAction> = [
  "merge",
  "ready",
  "draft",
  "close",
  "update-branch",
  "enable-auto-merge",
];

function subject(overrides: Partial<PullRequestActionSubject> = {}): PullRequestActionSubject {
  return {
    state: "open",
    isDraft: false,
    mergeability: "mergeable",
    autoMergeEnabled: false,
    baseComparison: "behind",
    capabilities: { actions: ACTIONS, mergeMethods: ["squash"], updateMethods: ["merge"] },
    viewerPermissions: { actions: ACTIONS, updateMethods: ["merge"] },
    mergeCapabilities: { merge: false, squash: true, rebase: false },
    ...overrides,
  };
}

describe("canPerformPullRequestAction", () => {
  it("needs host support, viewer permission, and a state the action applies to", () => {
    expect(canPerformPullRequestAction(subject(), "merge")).toBe(true);
    expect(
      canPerformPullRequestAction(
        subject({ viewerPermissions: { actions: [], updateMethods: [] } }),
        "merge",
      ),
    ).toBe(false);
    expect(canPerformPullRequestAction(subject(), "ready")).toBe(false);
    expect(canPerformPullRequestAction(subject({ isDraft: true }), "merge")).toBe(false);
    expect(canPerformPullRequestAction(subject({ state: "merged" }), "close")).toBe(false);

    const conflicting = subject({ mergeability: "conflicting" });
    expect(canPerformPullRequestAction(conflicting, "merge")).toBe(false);
    expect(canPerformPullRequestAction(conflicting, "enable-auto-merge")).toBe(false);
    expect(canPerformPullRequestAction(conflicting, "update-branch")).toBe(false);
    expect(canPerformPullRequestAction(subject(), "update-branch")).toBe(true);
    expect(
      canPerformPullRequestAction(subject({ baseComparison: "up-to-date" }), "update-branch"),
    ).toBe(false);
  });
});

describe("merging and closing from the list", () => {
  it("refuses a confirmed merge once the host drops its method or the action", () => {
    const squash = confirmedPullRequestMergeMethod("squash", "pr", mSource);
    expect(squash(subject())).toBe("squash");
    expect(() =>
      squash(subject({ mergeCapabilities: { merge: true, squash: false, rebase: true } })),
    ).toThrow("Refresh before merging");
    expect(() =>
      squash(subject({ viewerPermissions: { actions: ["close"], updateMethods: [] } })),
    ).toThrow("Refresh before merging");
    expect(() => squash(subject({ state: "closed" }))).toThrow("Refresh before merging");
  });

  it("closes the rest of a batch after refusals, a few at a time", async () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({ number: index + 1 }));
    const refused = new Set([1, 2, 5, 9, 12]);
    let closing = 0;
    let mostAtOnce = 0;
    const { closed, failure } = await closePullRequestBatch(
      entries,
      async ({ number }) => {
        mostAtOnce = Math.max(mostAtOnce, ++closing);
        await Promise.resolve();
        closing--;
        return refused.has(number) ? "No access" : null;
      },
      mSource,
    );
    expect(closed.map(({ number }) => number)).toEqual([3, 4, 6, 7, 8, 10, 11]);
    expect(mostAtOnce).toBe(4);
    expect(failure).toEqual({
      title: "Closed 7 of 12 pull requests",
      message: "#1: No access\n#2: No access\n#5: No access\n2 more could not be closed",
    });
  });
});
