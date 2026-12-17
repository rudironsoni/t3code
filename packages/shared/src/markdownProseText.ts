import type { Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { assistantMessageOpening } from "./assistantCitations.ts";
import {
  renderCodexInlineDirectivesAsMarkdown,
  splitCodexArtifactTemplateMarkdown,
} from "./codexMarkdownDirectives.ts";
import { markdownMathRanges } from "./markdownMath.ts";
import { remarkKeepWindowsProsePaths } from "./markdownWindowsPaths.ts";

type MarkdownNode = Root | RootContent;

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkKeepWindowsProsePaths);
const parseMarkdown = (markdown: string): Root => parser.parse(markdown);

function renderedText(node: MarkdownNode, restoreMath: (value: string) => string): string {
  if (
    node.type === "definition" ||
    node.type === "image" ||
    node.type === "imageReference" ||
    node.type === "html" ||
    (node.type === "code" && node.lang?.toLowerCase() === "mermaid")
  )
    return "";
  if ("value" in node) return restoreMath(node.value);
  if ("children" in node) {
    const inline =
      node.type === "paragraph" ||
      node.type === "heading" ||
      node.type === "link" ||
      node.type === "linkReference" ||
      node.type === "emphasis" ||
      node.type === "strong" ||
      node.type === "delete" ||
      node.type === "tableCell";
    return node.children
      .map((child) => renderedText(child, restoreMath))
      .filter((text) => text.length > 0)
      .join(inline ? "" : "\n");
  }
  return node.type === "break" ? "\n" : "";
}

/**
 * The prose a reader sees in `markdown`: blocks on their own lines, formulas as their TeX, and no
 * images, raw HTML, definitions or diagrams. `parse` lets a renderer apply its own normalization.
 */
export function markdownProseText(
  markdown: string,
  parse: (markdown: string) => Root = parseMarkdown,
): string {
  const formulas = markdownMathRanges(markdown);
  let marker = "\ue000t3math";
  while (markdown.includes(marker)) marker += "_";
  const tokens = formulas.map((_, index) => `${marker}${index}\ue001`);
  let cursor = 0;
  let prose = "";
  for (const [index, formula] of formulas.entries()) {
    prose += markdown.slice(cursor, formula.start) + tokens[index];
    cursor = formula.end;
  }
  prose += markdown.slice(cursor);
  return renderedText(parse(prose), (value) =>
    value.replace(new RegExp(`${marker}(\\d+)\ue001`, "g"), (_, index: string) => {
      const formula = formulas[Number(index)]!;
      const tex = formula.tex.trim();
      return formula.display ? `\\[\n${tex}\n\\]` : `\\(${tex}\\)`;
    }),
  );
}

/** A response's opening as prose, for renderers that draw markdown natively and expose no text. */
export function assistantMarkdownOpening(markdown: string) {
  const text = splitCodexArtifactTemplateMarkdown(markdown)
    .flatMap((segment) =>
      segment.kind === "markdown"
        ? [markdownProseText(renderCodexInlineDirectivesAsMarkdown(segment.markdown))]
        : [],
    )
    .filter((segment) => segment.trim())
    .join("\n");
  return assistantMessageOpening(text.trim() ? text : markdown);
}
