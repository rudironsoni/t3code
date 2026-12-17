import { describe, expect, it } from "@effect/vitest";

import {
  definitionDraftState,
  definitionFileName,
  parseSkippedRunsKept,
  plainCodeText,
  workflowHostLabel,
  workflowNameOptions,
} from "./workflows.logic.ts";

const snapshot = (workflows: ReadonlyArray<string>, runs: ReadonlyArray<string>) => ({
  workflows: workflows.map((name) => ({ name })),
  runs: runs.map((workflow) => ({ workflow })),
});

describe("workflowNameOptions", () => {
  it("joins the defined and run workflows of every host, once each and sorted", () => {
    expect(
      workflowNameOptions(
        [snapshot(["review", "deploy"], ["triage"]), snapshot([], ["deploy"])],
        null,
      ),
    ).toEqual(["deploy", "review", "triage"]);
  });

  it("keeps a chosen workflow that has gone at the front", () => {
    expect(workflowNameOptions([snapshot(["deploy"], [])], "retired")).toEqual([
      "retired",
      "deploy",
    ]);
    expect(workflowNameOptions([snapshot(["deploy"], [])], "deploy")).toEqual(["deploy"]);
  });
});

describe("definitionFileName", () => {
  it("adds .ts unless the name already ends in a script extension", () => {
    expect(definitionFileName(" triage ")).toBe("triage.ts");
    expect(definitionFileName("triage.mjs")).toBe("triage.mjs");
    expect(definitionFileName("triage.js")).toBe("triage.js");
    expect(definitionFileName("triage.json")).toBe("triage.json.ts");
  });

  it("has no name for blank input", () => {
    expect(definitionFileName("   ")).toBeNull();
  });
});

describe("parseSkippedRunsKept", () => {
  it("accepts whole numbers from 0 to the maximum", () => {
    expect(parseSkippedRunsKept("0")).toBe(0);
    expect(parseSkippedRunsKept(" 500 ")).toBe(500);
    expect(parseSkippedRunsKept("10000")).toBe(10_000);
  });

  it("refuses anything else", () => {
    for (const text of ["", "-1", "1.5", "10001", "5e2", "abc"]) {
      expect(parseSkippedRunsKept(text)).toBeNull();
    }
  });
});

describe("definitionDraftState", () => {
  it("is clean without a draft, or when the draft matches the file", () => {
    expect(definitionDraftState(null, "a")).toEqual({ dirty: false, stale: false });
    expect(definitionDraftState({ baseline: "a", text: "a" }, "a")).toEqual({
      dirty: false,
      stale: false,
    });
    expect(definitionDraftState({ baseline: "a", text: "b" }, "b")).toEqual({
      dirty: false,
      stale: false,
    });
  });

  it("is dirty when the draft differs from what it started from", () => {
    expect(definitionDraftState({ baseline: "a", text: "b" }, "a")).toEqual({
      dirty: true,
      stale: false,
    });
    expect(definitionDraftState({ baseline: undefined, text: "new" }, undefined)).toEqual({
      dirty: true,
      stale: false,
    });
  });

  it("is stale when the host's file moved on under the draft", () => {
    expect(definitionDraftState({ baseline: "a", text: "b" }, "c")).toEqual({
      dirty: true,
      stale: true,
    });
    expect(definitionDraftState({ baseline: undefined, text: "new" }, "theirs")).toEqual({
      dirty: true,
      stale: true,
    });
  });
});

describe("plainCodeText", () => {
  it("undoes smart punctuation", () => {
    expect(plainCodeText("“a” „b” ‘c’ x—y wait…")).toBe(`"a" "b" 'c' x--y wait...`);
  });

  it("leaves code alone", () => {
    const source = 'const { workflow } = T3;\nworkflow("x", {});\n';
    expect(plainCodeText(source)).toBe(source);
  });
});

describe("workflowHostLabel", () => {
  const hosts = [
    { environmentId: "a", label: "Mac", address: "mac.local" },
    { environmentId: "b", label: "Mac", address: null },
    { environmentId: "c", label: "Server", address: "server.lan" },
  ];

  it("names a host by its label, and by its address when another host shares the label", () => {
    expect(workflowHostLabel(hosts[0]!, hosts)).toBe("mac.local");
    expect(workflowHostLabel(hosts[1]!, hosts)).toBe("Mac");
    expect(workflowHostLabel(hosts[2]!, hosts)).toBe("Server");
  });
});
