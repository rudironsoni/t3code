import { iOS } from "nitro-core";
import type { View } from "nitro-ui-renderer/hybrids";

export * from "#nitro/SurfaceTabBarView";

/** A thread's surface tabs as a UITabBar (Liquid Glass and slide-to-select), scaled to its frame. iOS only. */
@iOS({ language: "swift", implementation: { className: "HybridSurfaceTabBarView" } })
export declare class SurfaceTabBarView extends View {
  public constructor();
  ids: string[];
  symbols: string[];
  labels: string[];
  badges: number[];
  selectedId: string;
  selectedColor: string;
  appearance: string;
  setOnSelect(listener: ((id: string) => void) | undefined): void;
}
