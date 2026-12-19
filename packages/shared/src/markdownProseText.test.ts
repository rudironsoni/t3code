import { describe, expect, it } from "vite-plus/test";

import {
  assistantMarkdownOpening,
  assistantMarkdownProse,
  markdownProseText,
} from "./markdownProseText.ts";

describe("assistantMarkdownOpening", () => {
  it("quotes what the reader sees, not the markdown source", () => {
    const opening = assistantMarkdownOpening(
      "## Done\n\nI added the **reply** action and `tests` pass.\n\n- Review [the diff](https://example.com)\n- Ship it",
    );
    expect(opening?.text).toBe(
      "Done\nI added the reply action and tests pass.\nReview the diff\nShip it",
    );
  });

  it("keeps formulas as TeX and drops images and raw HTML", () => {
    expect(markdownProseText("Area is $\\pi r^2$.\n\n![chart](a.png)\n\n<br/>")).toBe(
      "Area is \\(\\pi r^2\\).",
    );
  });

  it("keeps the backslashes of a Windows path in prose", () => {
    expect(markdownProseText("Saved to C:\\me\\.t3\\x.png")).toBe("Saved to C:\\me\\.t3\\x.png");
  });

  it("falls back to the source when nothing renders as prose", () => {
    expect(assistantMarkdownOpening("![chart](a.png)")?.text).toBe("![chart](a.png)");
  });

  it("gives each top-level block its range in the response prose", () => {
    const { text, blocks } = assistantMarkdownProse(
      "## Done\n\n![chart](a.png)\n\n- one\n- two\n\nArea is $x$.",
    );
    expect(text).toBe("Done\none\ntwo\nArea is \\(x\\).");
    expect(blocks.map(({ start, end }) => text.slice(start, end))).toEqual([
      "Done",
      "one\ntwo",
      "Area is \\(x\\).",
    ]);
  });
});
