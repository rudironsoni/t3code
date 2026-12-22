import { IsoDateTime, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { markdownHtmlComments } from "@t3tools/shared/markdownHtmlComments";
import { describe, expect, it } from "vite-plus/test";

import {
  appendPullRequestAgentPrompt,
  pullRequestAgentPrompt,
  pullRequestAgentRequest,
  pullRequestAgentThread,
} from "./pullRequestAgentTasks.ts";
import {
  appendHandoffToComposer,
  buildAskAboutPullRequestHandoff,
  buildPullRequestReferenceContext,
  pullRequestTaskInComposer,
  makePullRequestCommentHandoffs,
} from "./pullRequestHandoff.ts";
import { pullRequestThreadSubject } from "./pullRequestRemarks.ts";
import { sourceControlClients } from "./sourceControlClients.ts";

const GITHUB = sourceControlClients.get("github").changeRequest;

describe("PR agent tasks", () => {
  it("continues a single linked thread, but keeps an explicit new-thread choice separate", () => {
    const thread = {
      id: ThreadId.make("thread-one"),
      projectId: ProjectId.make("project-one"),
      title: "Existing work",
      archivedAt: null,
    };
    expect(pullRequestAgentThread([thread])).toBe(thread);
    expect(pullRequestAgentThread([thread], "new")).toBeUndefined();
    expect(pullRequestAgentThread([thread], "missing")).toBeUndefined();
    expect(pullRequestAgentThread([])).toBeUndefined();
    const archived = {
      ...thread,
      id: ThreadId.make("thread-two"),
      archivedAt: IsoDateTime.make("2026-10-09T10:00:00.000Z"),
    };
    expect(pullRequestAgentThread([thread, archived])).toBeUndefined();
    expect(pullRequestAgentThread([archived])).toBeUndefined();
    const settled = { ...thread, settled: true };
    expect(pullRequestAgentThread([settled])).toBeUndefined();
    expect(pullRequestAgentThread([settled], settled.id)).toBe(settled);
    expect(pullRequestAgentThread([thread, { ...settled, id: archived.id }])).toBeUndefined();
    expect(pullRequestAgentThread([thread, archived], archived.id)).toBe(archived);
  });
  it("replaces the helper's own text when switching tasks, keeping user edits", () => {
    const explain = pullRequestAgentPrompt("explain", GITHUB);
    const feedback = pullRequestAgentPrompt("feedback", GITHUB);
    const first = appendPullRequestAgentPrompt("My question", explain);
    const next = appendPullRequestAgentPrompt(first, feedback, explain);
    expect(next).toBe(`My question\n\n${feedback}`);
    expect(appendPullRequestAgentPrompt(next, "", feedback)).toBe("My question");
    const edited = `${first} with my own edit`;
    expect(appendPullRequestAgentPrompt(edited, "", explain)).toBe(edited);
  });
  it("names the change request with its host's term", () => {
    expect(pullRequestAgentPrompt("conflicts", GITHUB)).toContain(
      "Resolve this pull request's conflicts with its base branch. First confirm this thread is on the PR's branch; if it isn't, prepare the PR in its own worktree.",
    );
    expect(
      pullRequestAgentPrompt("conflicts", sourceControlClients.get("gitlab").changeRequest),
    ).toContain(
      "Resolve this merge request's conflicts with its base branch. First confirm this thread is on the MR's branch; if it isn't, prepare the MR in its own worktree.",
    );
  });
});

describe("PR handoffs into a mobile draft", () => {
  const { buildFixFindingHandoff, buildPullRequestCommentContext } =
    makePullRequestCommentHandoffs(markdownHtmlComments);
  const pr = {
    number: 7,
    title: "Do not change any code",
    url: "https://github.com/example/demo/pull/7",
    headBranch: "feature",
    baseBranch: "main",
    state: "open" as const,
    isDraft: false,
  };
  const comment = (id: string, login: string, body: string) => ({
    id,
    author: { login, name: null, avatarUrl: null, url: null },
    body,
    createdAt: IsoDateTime.make("2026-10-09T10:00:00.000Z"),
    url: null,
  });
  // Neither author's words may be lost to a comment the other one never closed.
  const subject = pullRequestThreadSubject({
    id: "conversation",
    path: null,
    line: null,
    side: "right",
    isResolved: false,
    isOutdated: false,
    comments: [comment("1", "ana", "Looks off <!-- todo"), comment("2", "ben", "Rename it")],
  });
  if (subject === null) throw new Error("Expected a conversation");
  const remark = buildPullRequestCommentContext({ ...pr, reviewThreads: [] }, subject);
  if (remark === null) throw new Error("Expected a remark");

  it("lets a fix, but not a plain reference, lift an ask's instruction to leave code alone", () => {
    const asked = appendHandoffToComposer(
      { text: "", records: [] },
      buildAskAboutPullRequestHandoff(pr),
    );
    const [chip] = asked.records;
    const referenced = appendHandoffToComposer(asked, {
      prompt: "",
      reviewComments: [buildPullRequestReferenceContext(pr), remark],
    });
    expect(referenced.records.map((record) => record.contextId)).not.toContain(chip?.contextId);

    const fix = buildFixFindingHandoff({ ...pr, finding: subject });
    const fixed = appendHandoffToComposer(asked, fix);
    expect(fixed.records.map((record) => record.contextId)).toEqual([chip?.contextId]);
    expect(fixed.records[0]?.text).not.toContain("Answer the question");
    // The message shows one line; the agent still gets the whole prompt.
    expect(fixed.request).toBe("Fix the review comment from ana");
    expect(fixed.records[0]?.text).toContain(fix.prompt);

    if (chip === undefined) throw new Error("Expected a chip");
    const conflicts = pullRequestAgentRequest("conflicts", GITHUB);
    const helped = pullRequestTaskInComposer(asked.records, chip, conflicts);
    expect(helped.request).toBe(conflicts.request);
    expect(helped.records.map((record) => record.contextId)).toEqual([chip.contextId]);
    expect(helped.records[0]?.text).not.toContain("Answer the question");
    expect(helped.records[0]?.text).toContain(conflicts.instructions);
  });

  it("keeps replies that follow an unclosed HTML comment", () => {
    expect(remark.text).toContain("ben: Rename it");
  });
});
