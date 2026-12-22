import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

const parser = unified().use(remarkParse).use(remarkGfm).freeze();

/** The HTML comments `markdown` hides when rendered, not the ones it shows in code, as offsets. */
export function markdownHtmlComments(markdown: string): Array<{ start: number; end: number }> {
  if (!markdown.includes("<!--")) return [];
  const comments: Array<{ start: number; end: number }> = [];
  const nodes = [...parser.parse(markdown).children] as Array<{
    readonly type: string;
    readonly children?: ReadonlyArray<never>;
    readonly position?: {
      readonly start: { readonly offset?: number | undefined };
      readonly end: { readonly offset?: number | undefined };
    };
  }>;
  for (const node of nodes) {
    if (node.children) nodes.push(...node.children);
    if (node.type !== "html") continue;
    const from = node.position?.start.offset ?? 0;
    const to = node.position?.end.offset ?? from;
    for (const match of markdown.slice(from, to).matchAll(/<!--(?!-?>)[\s\S]*?(?:-->|$)/gu)) {
      const start = from + match.index;
      comments.push({ start, end: start + match[0].length });
    }
  }
  return comments.sort((left, right) => left.start - right.start);
}
