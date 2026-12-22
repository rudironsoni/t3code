import { describe, expect, it } from "vite-plus/test";

import {
  deriveLayout,
  deriveWorkspacePaneLayout,
  INSPECTOR_MIN_MAIN_WIDTH,
  nativeInspectorColumnWidth,
} from "./layout";

describe("native workspace sizing", () => {
  it.each([
    { width: 669, height: 951, hasHinge: true, nativeWorkspace: true, overlay: true },
    { width: 669, height: 951, hasHinge: false, nativeWorkspace: true, overlay: false },
  ])(
    "overlays only a native unfolded portrait Duo sidebar: %j",
    ({ overlay, nativeWorkspace, ...size }) => {
      const nativeMetrics = {
        ...size,
        horizontalSizeClass: "regular" as const,
        verticalBarEdge: "none" as const,
        safeArea: { top: 24, bottom: 20, left: 0, right: 0 },
        reservedRegions: [],
      };
      const layout = deriveLayout({ ...size, nativeMetrics, nativeWorkspace });
      expect(layout.variant === "medium").toBe(overlay);
      expect(layout.listPaneWidth).toBe(overlay ? 350 : size.width === 951 ? 304 : 280);
      for (const primarySidebarPreferredVisible of [true, false]) {
        expect(
          deriveWorkspacePaneLayout({
            layout,
            viewportWidth: size.width,
            primarySidebarPreferredVisible,
            auxiliaryPanePreferredVisible: false,
          }).contentPaneWidth,
        ).toBe(
          !overlay && primarySidebarPreferredVisible
            ? size.width - (layout.listPaneWidth ?? 0)
            : size.width,
        );
      }
    },
  );

  it.each([
    { width: 600, horizontalSizeClass: "regular" as const, split: true },
    { width: 599, horizontalSizeClass: "regular" as const, split: false },
    { width: 715, horizontalSizeClass: "compact" as const, split: false },
  ])("respects UIKit collapse and native column minimums: %j", ({ split, ...size }) => {
    const nativeMetrics = {
      ...size,
      height: 800,
      verticalBarEdge: "none" as const,
      safeArea: { top: 32, bottom: 20, left: 0, right: 0 },
      reservedRegions: [],
    };
    expect(
      deriveLayout({ ...nativeMetrics, nativeMetrics, nativeWorkspace: true }).usesSplitView,
    ).toBe(split);
  });
});

describe("width classes", () => {
  it.each([
    { width: 599, height: 900, variant: "compact" },
    { width: 600, height: 900, variant: "medium" },
    { width: 720, height: 900, variant: "expanded" },
    { width: 719, height: 400, variant: "compact" },
    { width: 720, height: 400, variant: "expanded" },
    { width: 900, height: 599, isPad: true, variant: "compact" },
  ] as const)("classes a window without native columns by size: %j", ({ variant, ...size }) => {
    expect(deriveLayout(size).variant).toBe(variant);
  });

  it.each([
    { width: 819, variant: "compact" },
    { width: 820, variant: "expanded" },
  ] as const)(
    "fits short phone columns inside the horizontal safe area: %j",
    ({ width, variant }) => {
      const nativeMetrics = {
        width,
        height: 400,
        horizontalSizeClass: "compact" as const,
        verticalBarEdge: "none" as const,
        safeArea: { top: 0, bottom: 20, left: 50, right: 50 },
        reservedRegions: [],
      };
      expect(deriveLayout({ ...nativeMetrics, nativeMetrics }).variant).toBe(variant);
    },
  );
});

describe("phone inspector column", () => {
  const paneAt = (viewportWidth: number, height: number, phoneInspectorColumn: boolean) =>
    deriveWorkspacePaneLayout({
      layout: deriveLayout({ width: viewportWidth, height }),
      viewportWidth,
      primarySidebarPreferredVisible: true,
      auxiliaryPanePreferredVisible: true,
      phoneInspectorColumn,
    });

  it("opens beside the page on a phone held sideways, in place of the sidebar", () => {
    const pane = paneAt(792, 402, true);
    expect(pane).toMatchObject({ auxiliaryPaneVisible: true, primarySidebarVisible: false });
    expect(792 - pane.auxiliaryPaneWidth!).toBeGreaterThanOrEqual(INSPECTOR_MIN_MAIN_WIDTH);
  });

  it("stays a sheet on an upright phone and on a tablet window as narrow", () => {
    expect(paneAt(402, 874, true).supportsAuxiliaryPane).toBe(false);
    expect(paneAt(792, 1_000, false).supportsAuxiliaryPane).toBe(false);
  });
});

describe("deriveWorkspacePaneLayout", () => {
  it.each([
    { width: 1_194, height: 834, horizontalSafeArea: 0, fraction: 0.4, suppressed: false },
    { width: 1_032, height: 1_376, horizontalSafeArea: 0, fraction: 0.4, suppressed: true },
  ])(
    "steps the sidebar aside for the native inspector only when the page gets too narrow ($width wide)",
    ({ width, height, horizontalSafeArea, fraction, suppressed }) => {
      const layout = deriveLayout({ width, height });
      for (const primarySidebarPreferredVisible of [true, false]) {
        expect(
          deriveWorkspacePaneLayout({
            layout,
            viewportWidth: width,
            horizontalSafeArea,
            nativeWorkspace: true,
            primarySidebarPreferredVisible,
            auxiliaryPanePreferredVisible: true,
            nativeInspectorWidth: nativeInspectorColumnWidth({
              viewportWidth: width,
              horizontalSafeArea,
              fraction,
            }),
          }),
        ).toMatchObject({
          primarySidebarVisible: primarySidebarPreferredVisible && !suppressed,
          primarySidebarSuppressedByAuxiliary: primarySidebarPreferredVisible && suppressed,
          auxiliaryPaneVisible: true,
        });
      }
    },
  );
});
