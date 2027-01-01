# Mobile

## Layout and navigation

- Feature screens never branch on width or platform. Keep selection in the [stack](../../apps/mobile/src/Stack.tsx).
  Declare `<Inspector>` and call `showInspector()`. The shell chooses sheet or column.
  A sideways phone gets the column once page and column both keep their minimum widths; the sidebar steps aside.
  iPhone (except the unfolded Duo) and iPadOS 18–25 share JS columns with Android.
- Android and iPhone mount Home twice. For Back, accept focus or `usePaneRole() === "sidebar"`.
  Use [selectWorkspaceDetail](../../apps/mobile/src/features/layout/workspace/workspace-detail-selection.ts)
  to replace selection and `StackActions.push` for a Back path. Sidebar transitions also fire for layout changes.
- On an upright phone a chat slides aside for a [second copy of the list](../../apps/mobile/src/features/layout/thread-list-panel.tsx).
  Its bar has the sidebar button in place of Back, and UIKit turns off swipe-back without one, so the page has its own swipe.
- Attach only the active iOS inspector. Opacity leaves hidden native bars over the visible pane.
  Wait for `InspectorSheetContext` dismissal before opening another route.
- A thread's surfaces (terminal, files, diffs, links, previews) open as panel tabs, from the header's panel
  button, its More actions menu, or a swipe left from the window's right edge. The tab strip replaces the pane
  title, so the panel keeps one bar.
- Without an inspector column the panel is a [side
  panel](../../apps/mobile/src/features/layout/side-panel.tsx) that keeps its panes while hidden. In portrait
  the page slides aside, a strip of it closes the panel, and what the panel opens closes it. In landscape the
  page narrows only once the panel covers it, so it never reflows mid-slide.
- The panel's bar, not its panes, ends with Maximize on every tab. It grows that panel, or iOS's inspector
  column, over the window in place instead of opening the surface's own route, and every Back restores it
  before going anywhere else.
- Push a page opened from a panel with `fromPanel: true` and declare no panes on it: the panel stays as it was
  beside it, and the page's header carries the panel's only toggle.
- Keep the brand in `headerTitle` or UIKit can turn it into Back. Preserve the
  [screens fork](../../apps/mobile/deps/README.md#react-native-screens)'s title geometry and independent
  header caches. Register scrollers via `NativeScrollViewMarker` or `NativeScrollView`.
  Horizontal lists yield to Back at their leading edge.
- Pin video URLs through token refresh and restore audio without deactivating the shared session.
  Give Quick Look temporary copies. Custom zoom breaks native dismissal. Hold file leases until
  dismissal finishes.

## Development

- Metro bundles pnpm's copy of local modules. Run `vp i` after editing their TypeScript.
- [Hot reload](../../apps/mobile/src/lib/hot-swappable-atom-runtime.ts) must preserve the atom registry
  or mounted listeners disappear. Scope supervisors under it to close late sockets.
- Remove fixed [compiler exceptions](../../apps/mobile/src/reactCompilerCoverage.test.ts) and manual memoization together.
