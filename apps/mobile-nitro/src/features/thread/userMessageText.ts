import { pastedSecretReferenceFiles } from "@t3tools/client-runtime/secret-request";
import { withLiteralBareMarkers } from "@t3tools/client-runtime/user-message";
import type {
  OrchestrationMessageContext,
  ComposerContextRecord,
  ResponseContextRecord,
} from "@t3tools/contracts/composerContext";
import { collectAssistantCitations } from "@t3tools/shared/assistantCitations";
import {
  collectComposerContextReferences,
  formatComposerContextHref,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";

// Anything markdown would draw differently from plain text: inline syntax, links and bare URLs,
// mail addresses, model mentions, list items, setext underlines and rules, indented code.
const MARKDOWN_HINT =
  /[`*_~[\]<>#|\\$&@]|:\/\/|www\.|model:|^[ \t]*(?:[-+]|\d+[.)])[ \t]|^[ \t]*[-=]+[ \t]*$|^(?: {4}|\t)/im;
const MARKDOWN_SYNTAX = /[\\`*_~[\]<>#|&$]/g;
// A `$skill` mention under any currency sign, as apps/mobile recognises them.
const SKILL_MENTION = /\p{Sc}[A-Za-z0-9]/u;
const MAX_CACHED = 256;

const EMPTY_ATTACHMENT_IDS: ReadonlySet<string> = new Set();

/** Attachments a user message's text references as inline chips. */
export function inlineReferencedAttachmentIds(message: {
  readonly text: string;
  readonly context?: OrchestrationMessageContext | undefined;
}): ReadonlySet<string> {
  const records = message.context?.records ?? [];
  if (records.length === 0) return EMPTY_ATTACHMENT_IDS;
  const referenced = new Set(
    collectComposerContextReferences(message.text).map((reference) => reference.contextId),
  );
  if (referenced.size === 0) return EMPTY_ATTACHMENT_IDS;
  return new Set(
    records.flatMap((record) =>
      "attachmentId" in record && referenced.has(record.contextId) ? [record.attachmentId] : [],
    ),
  );
}

/** A saved key reads as its name, as the bubble shows other context chips by their labels. */
export function withSecretNames(text: string): string {
  const secrets = pastedSecretReferenceFiles(text);
  let named = text;
  for (let index = secrets.length - 1; index >= 0; index--) {
    const { name, start, end } = secrets[index]!;
    named = named.slice(0, start) + name + named.slice(end);
  }
  return named;
}

/**
 * A user message without its citations: the bubble draws each as a chip above the text, where
 * apps/mobile draws it inline, so the text keeps only what was typed around it.
 */
export function withoutAssistantCitations(text: string): string {
  const citations = collectAssistantCitations(text);
  if (citations.length === 0) return text;
  let typed = "";
  let cursor = 0;
  for (const citation of citations) {
    typed += text.slice(cursor, citation.start);
    cursor = citation.end;
    // The composer follows a chip with one space, which would double the space before it.
    if (text[cursor] === " " && (typed === "" || /\s$/.test(typed))) cursor += 1;
  }
  const rest = text.slice(cursor);
  // A chip on its own first line leaves that line empty, and plain text would draw it.
  return typed === "" ? rest.replace(/^(?:[ \t]*\r?\n)+/, "") : typed + rest;
}

const cache = new Map<string, string>();

/**
 * A user message as the markdown its bubble renders, or null when plain text (`shown`) draws the
 * same. Context references stay links, which the bubble draws as chips (`contextLinksJson`).
 */
export function userMessageMarkdown(source: string, shown: string): string | null {
  if (
    !MARKDOWN_HINT.test(shown) &&
    !SKILL_MENTION.test(shown) &&
    collectComposerContextReferences(source).length === 0
  ) {
    return null;
  }
  let markdown = cache.get(source);
  if (markdown === undefined) {
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
    markdown = withoutAssistantCitations(
      replaceComposerContextReferences(source, (reference) => {
        const label = (reference.label || reference.kind).replace(MARKDOWN_SYNTAX, "\\$&");
        return `[${label}](${formatComposerContextHref(reference.kind, reference.contextId)})`;
      }),
    )
      // Leading blank lines go, but not the indent that makes a first line code.
      .replace(/^(?:[ \t]*\n)+/, "")
      .trimEnd();
    markdown = withLiteralBareMarkers(markdown);
    cache.set(source, markdown);
  }
  return markdown;
}

/** The responses a message replies to, out of its text, so the bubble shows each as a chip. */
export function splitResponseReplies(
  text: string,
  records: ReadonlyArray<ComposerContextRecord> | undefined,
): { readonly text: string; readonly replies: ReadonlyArray<ResponseContextRecord> } {
  const replies: ResponseContextRecord[] = [];
  const rest = replaceComposerContextReferences(text, (reference) => {
    const record = records?.find((entry) => entry.contextId === reference.contextId);
    if (reference.kind !== "response" || record?.kind !== "response" || !("citation" in record)) {
      return reference.source;
    }
    if (!replies.includes(record)) replies.push(record);
    return "";
  });
  return replies.length === 0 ? { text, replies } : { text: rest.trim(), replies };
}
