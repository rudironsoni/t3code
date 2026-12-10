import { describe, expect, it } from "vite-plus/test";
import {
  NAVIGATION_TAB_ORDER,
  resolveHiddenNavigationTabs,
  visibleNavigationTabs,
} from "./navigation-tab-order";

describe("navigation tab order", () => {
  it("shows pull requests and issues as separate tabs one after the other", () => {
    expect(NAVIGATION_TAB_ORDER).toEqual(["threads", "pullRequests", "issues", "usage"]);
    expect(visibleNavigationTabs()).toEqual(["threads", "pullRequests", "issues", "usage"]);
  });

  it("drops a tab hidden in the navigation settings", () => {
    expect(visibleNavigationTabs(undefined, resolveHiddenNavigationTabs(["issues"]))).toEqual([
      "threads",
      "pullRequests",
      "usage",
    ]);
  });
});
