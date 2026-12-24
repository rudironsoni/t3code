import { describe, expect, it } from "vite-plus/test";

import { labelNeedsOwnLine } from "./fieldLabel";

describe("labelNeedsOwnLine", () => {
  it("moves only a label with a word too wide for the column", () => {
    for (const label of ["ANTHROPIC_API_KEY", "Klienthemlighet"]) {
      expect(labelNeedsOwnLine(label, 1)).toBe(true);
    }
    for (const label of ["Name", "Token endpoint", "Custom model ID", "クライアントシークレット"]) {
      expect(labelNeedsOwnLine(label, 1)).toBe(false);
    }
    expect(labelNeedsOwnLine("Token endpoint", 1.45)).toBe(true);
  });
});
