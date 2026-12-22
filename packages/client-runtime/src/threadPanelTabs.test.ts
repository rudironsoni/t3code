import { describe, expect, it } from "vite-plus/test";

import {
  closeThreadPanelTab,
  emptyThreadPanelTabs,
  openThreadPanelTab,
  setThreadPanelOpen,
} from "./threadPanelTabs.ts";

describe("thread panel tabs", () => {
  it("closes to the neighbour, then hides with the last tab", () => {
    let state = emptyThreadPanelTabs<string>();
    state = openThreadPanelTab(state, "diffs");
    state = openThreadPanelTab(state, "files");
    state = openThreadPanelTab(state, "links");
    state = openThreadPanelTab(state, "files");
    expect(state).toEqual({ tabs: ["diffs", "files", "links"], active: "files", open: true });
    state = closeThreadPanelTab(state, "files");
    expect(state).toEqual({ tabs: ["diffs", "links"], active: "links", open: true });
    state = closeThreadPanelTab(state, "links");
    expect(state.active).toBe("diffs");
    state = closeThreadPanelTab(state, "diffs");
    expect(state).toEqual({ tabs: [], active: null, open: false });
  });

  it("keeps the tabs while hidden", () => {
    let state = openThreadPanelTab(emptyThreadPanelTabs<string>(), "agents");
    state = setThreadPanelOpen(state, false);
    expect(state).toEqual({ tabs: ["agents"], active: "agents", open: false });
    expect(setThreadPanelOpen(state, true).open).toBe(true);
    expect(setThreadPanelOpen(emptyThreadPanelTabs<string>(), true).open).toBe(false);
  });
});
