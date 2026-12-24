import { describe, expect, it } from "@effect/vitest";
import { ASSISTANT_CITATION_MAX_TEXT_LENGTH } from "@t3tools/contracts/assistantCitations";
import { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  assistantCitationLabel,
  createAssistantTextSelector,
  findAssistantCitationText,
} from "@t3tools/shared/assistantCitations";

import {
  assistantCitationDraftWithinLimit,
  selectedCitationPassage,
  extractQuotablePassages,
} from "./assistantCitationHelpers.ts";

describe("AssistantCitationSheet helpers", () => {
  it("keeps the selected occurrence when dragging either handle", () => {
    const text = "one 🚀 one";
    for (const [start, end] of [
      [7, 10],
      [10, 7],
    ] as const) {
      expect(selectedCitationPassage(text, start, end)).toEqual({ text: "one", start: 7, end: 10 });
    }
  });

  it("clamps a long passage without splitting an emoji", () => {
    const markdown = `${"a".repeat(ASSISTANT_CITATION_MAX_TEXT_LENGTH - 1)}\u{1F680}${"b".repeat(100)}`;
    const {
      prose,
      passages: [passage],
    } = extractQuotablePassages(markdown);
    expect(passage?.text).toBe("a".repeat(ASSISTANT_CITATION_MAX_TEXT_LENGTH - 1));
    expect(prose.slice(passage!.start, passage!.end)).toBe(passage!.text);
  });

  it("extracts trimmed non-empty passages with exact offsets", () => {
    const markdown =
      "First paragraph here.\n\nSecond paragraph\nwith a line break.\n\n   \n\nThird.";
    const { prose, passages } = extractQuotablePassages(markdown);
    expect(passages).toHaveLength(3);
    expect(passages[0]?.text).toBe("First paragraph here.");
    expect(prose.slice(passages[0]!.start, passages[0]!.end)).toBe(passages[0]!.text);
    expect(passages[1]?.text).toBe("Second paragraph\nwith a line break.");
    expect(prose.slice(passages[1]!.start, passages[1]!.end)).toBe(passages[1]!.text);
    expect(passages[2]?.text).toBe("Third.");
  });

  it("offers each block as the prose a reader sees and cites it there", () => {
    const markdown = [
      "## Done",
      "I added `clamp` next to **sum** and the tests pass.",
      "- Reads the manifest first\n- Asks before it writes",
      "```ts\nclamp(12, 0, 10); // 10\n```",
      "| Step | Tool |\n| --- | --- |\n| Read | `read` |",
      "![chart](a.png)",
    ].join("\n\n");
    const { prose, passages } = extractQuotablePassages(markdown);
    expect(passages.map((passage) => passage.text)).toEqual([
      "Done",
      "I added clamp next to sum and the tests pass.",
      "Reads the manifest first\nAsks before it writes",
      "clamp(12, 0, 10); // 10",
      "Step\nTool\nRead\nread",
    ]);
    for (const passage of passages) {
      const selector = createAssistantTextSelector(prose, passage.start, passage.end);
      expect(selector?.text).toBe(passage.text);
      expect(findAssistantCitationText(prose, selector!)).not.toBeNull();
    }
    const heading = createAssistantTextSelector(prose, passages[0]!.start, passages[0]!.end)!;
    expect(
      assistantCitationLabel({
        version: 1,
        environmentId: EnvironmentId.make("env"),
        threadId: ThreadId.make("thread"),
        messageId: MessageId.make("assistant"),
        ...heading,
      }),
    ).toBe("Done");
  });

  it("quotes CRLF replies with plain line breaks", () => {
    const { passages } = extractQuotablePassages("First line\r\nsecond line\r\n\r\nThird.");
    expect(passages.map((passage) => passage.text)).toEqual(["First line\nsecond line", "Third."]);
  });

  it("offers nothing when no prose renders", () => {
    expect(extractQuotablePassages("![chart](a.png)\n\n<br/>").passages).toEqual([]);
  });

  it("checks draft length limit with citations", () => {
    expect(assistantCitationDraftWithinLimit("Short reply")).toBe(true);
    expect(assistantCitationDraftWithinLimit("a".repeat(200_000))).toBe(false);
  });
});
