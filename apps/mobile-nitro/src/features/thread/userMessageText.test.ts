import { EnvironmentId, MessageId, ThreadId, TurnItemId } from "@t3tools/contracts";
import {
  formatComposerContextReference,
  responseContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";

import { splitResponseReplies, userMessageMarkdown } from "./userMessageText.ts";

const markdown = (text: string) => userMessageMarkdown(text, text);

describe("userMessageMarkdown", () => {
  it("leaves text without links or markdown to the plain text node", () => {
    expect(markdown("fix the build, then run it again\n\nthanks")).toBeNull();
  });

  it("renders links, bare URLs and file code spans as markdown", () => {
    expect(markdown("see https://example.com/a")).toBe("see https://example.com/a");
    expect(markdown("open `src/app.ts`")).toBe("open `src/app.ts`");
    expect(markdown("[docs](https://example.com)")).toBe("[docs](https://example.com)");
  });

  it("shows a context reference as its label, not as markdown", () => {
    const source = "look at [a_b*.ts](t3-context://v1/mention/ctx1) and https://example.com";
    expect(userMessageMarkdown(source, "look at a_b*.ts and https://example.com")).toBe(
      "look at a\\_b\\*.ts and https://example.com",
    );
    // Alone on its line, a label of dashes would be a divider and one of `=` a heading underline.
    expect(userMessageMarkdown("[---](t3-context://v1/mention/ctx2)", "---")).toBe("\\---");
    expect(
      userMessageMarkdown(
        "[-config.ts](t3-context://v1/mention/ctx4) https://example.com",
        "-config.ts https://example.com",
      ),
    ).toBe("-config.ts https://example.com");
    expect(userMessageMarkdown("title\n[===](t3-context://v1/mention/ctx3)", "title\n===")).toBe(
      "title\n\\===",
    );
  });
});

describe("splitResponseReplies", () => {
  const citation = {
    version: 1 as const,
    environmentId: EnvironmentId.make("env"),
    threadId: ThreadId.make("thread"),
    messageId: MessageId.make("message"),
    text: "first fixture turn complete",
    start: 0,
    end: 27,
    prefix: "",
    suffix: "",
  };
  const reply = responseContextRecord({
    citation,
    itemId: TurnItemId.make("item"),
    subagents: [],
  });

  it("lifts the responses a message replies to out of its text", () => {
    const text = `${formatComposerContextReference(reply)} Second reply`;
    expect(splitResponseReplies(text, [reply])).toEqual({ text: "Second reply", replies: [reply] });
  });

  it("leaves a reference whose record is missing as text", () => {
    const text = `${formatComposerContextReference({ ...reply, contextId: responseContextRecord({ citation: { ...citation, messageId: MessageId.make("other") }, itemId: TurnItemId.make("item"), subagents: [] }).contextId })} hi`;
    expect(splitResponseReplies(text, [reply])).toEqual({ text, replies: [] });
  });
});
