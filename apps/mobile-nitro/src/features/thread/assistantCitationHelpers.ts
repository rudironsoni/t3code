import { ASSISTANT_CITATION_MAX_TEXT_LENGTH } from "@t3tools/contracts/assistantCitations";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS } from "@t3tools/contracts/chatAttachment";
import {
  expandAssistantCitationsForProvider,
  splitsSurrogatePair,
} from "@t3tools/shared/assistantCitations";
import { assistantMarkdownProse } from "@t3tools/shared/markdownProseText";

export function assistantCitationDraftWithinLimit(text: string): boolean {
  return (
    text.length <= PROVIDER_SEND_TURN_MAX_INPUT_CHARS &&
    expandAssistantCitationsForProvider(text).length <= PROVIDER_SEND_TURN_MAX_INPUT_CHARS
  );
}

export function selectedCitationPassage(text: string, anchor: number, focus: number) {
  const start = Math.min(anchor, focus);
  const end = Math.max(anchor, focus);
  return { text: text.slice(start, end), start, end };
}

/** Splits a response into the passages a reader sees, with their offsets in its prose. */
export function extractQuotablePassages(markdown: string): {
  readonly prose: string;
  readonly passages: ReadonlyArray<{
    readonly text: string;
    readonly start: number;
    readonly end: number;
  }>;
} {
  const { text: prose, blocks } = assistantMarkdownProse(markdown.replace(/\r\n/g, "\n"));
  const passages: Array<{ readonly text: string; readonly start: number; readonly end: number }> =
    [];
  for (const block of blocks) {
    const source = prose.slice(block.start, block.end);
    const trimmed = source.trim();
    if (trimmed.length === 0) continue;
    const clampEnd =
      ASSISTANT_CITATION_MAX_TEXT_LENGTH -
      (splitsSurrogatePair(trimmed, ASSISTANT_CITATION_MAX_TEXT_LENGTH) ? 1 : 0);
    const clamped =
      trimmed.length > ASSISTANT_CITATION_MAX_TEXT_LENGTH
        ? trimmed.slice(0, clampEnd).trimEnd()
        : trimmed;
    const start = block.start + source.length - source.trimStart().length;
    passages.push({ text: clamped, start, end: start + clamped.length });
  }
  return { prose, passages };
}
