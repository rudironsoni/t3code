/**
 * The tabs of a thread's side panel, as on desktop: each surface opened becomes a tab, closing one
 * moves to its neighbour, closing the last hides the panel, and hiding keeps the tabs for later.
 */
export interface ThreadPanelTabs<Id extends string> {
  readonly tabs: ReadonlyArray<Id>;
  readonly active: Id | null;
  readonly open: boolean;
}

export function emptyThreadPanelTabs<Id extends string>(): ThreadPanelTabs<Id> {
  return { tabs: [], active: null, open: false };
}

/** Shows `id`, adding its tab at the end if it has none. */
export function openThreadPanelTab<Id extends string>(
  state: ThreadPanelTabs<Id>,
  id: Id,
): ThreadPanelTabs<Id> {
  const tabs = state.tabs.includes(id) ? state.tabs : [...state.tabs, id];
  if (tabs === state.tabs && state.active === id && state.open) return state;
  return { tabs, active: id, open: true };
}

/** Removes `id`'s tab; the panel moves to the tab after it, or before it, or hides when none is left. */
export function closeThreadPanelTab<Id extends string>(
  state: ThreadPanelTabs<Id>,
  id: Id,
): ThreadPanelTabs<Id> {
  const index = state.tabs.indexOf(id);
  if (index === -1) return state;
  const tabs = state.tabs.filter((tab) => tab !== id);
  if (tabs.length === 0) return { tabs, active: null, open: false };
  const active = state.active === id ? (tabs[index] ?? tabs[index - 1] ?? null) : state.active;
  return { tabs, active, open: state.open };
}

/** Hides or shows the panel, keeping its tabs; showing one with no tabs does nothing. */
export function setThreadPanelOpen<Id extends string>(
  state: ThreadPanelTabs<Id>,
  open: boolean,
): ThreadPanelTabs<Id> {
  if (state.open === open || (open && state.active === null)) return state;
  return { ...state, open };
}

/**
 * The tab the panel reopens on: its last one, else the newest tab still usable, else the first
 * usable surface. Never one that can no longer open, which would close at once and keep the panel
 * from opening at all.
 */
export function threadPanelTabToReopen<Id extends string>(
  state: ThreadPanelTabs<Id>,
  usable: (id: Id) => boolean,
  surfaces: ReadonlyArray<Id>,
): Id | undefined {
  if (state.active !== null && usable(state.active)) return state.active;
  return state.tabs.findLast(usable) ?? surfaces.find(usable);
}
