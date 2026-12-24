import type {
  PreviewEvent,
  PreviewListResult,
  PreviewNavStatus,
  PreviewSessionSnapshot,
} from "@t3tools/contracts/preview";
import { mSource, msg, type M } from "gt-i18n";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { parseScopedThreadKey } from "../environment/scoped.ts";
import type { createPreviewEnvironmentAtoms } from "./preview.ts";

type PreviewEnvironmentAtoms<R, E> = ReturnType<typeof createPreviewEnvironmentAtoms<R, E>>;

export interface ThreadPreviewTabs {
  readonly serverEpoch: string | null;
  readonly revision: number;
  readonly sessions: ReadonlyArray<PreviewSessionSnapshot>;
  readonly listed: boolean;
}

export interface ServerBrowserTabs {
  readonly tabs: ReadonlyArray<PreviewSessionSnapshot>;
  readonly loaded: boolean;
}

const EMPTY_TABS: ThreadPreviewTabs = {
  serverEpoch: null,
  revision: 0,
  sessions: [],
  listed: false,
};

const MAX_REPLAY_EVENTS = 200;
const PREVIEW_TABS_IDLE_TTL_MS = 5 * 60_000;

function applyPreviewEvent(current: ThreadPreviewTabs, event: PreviewEvent): ThreadPreviewTabs {
  if (event.revision <= current.revision) return current;
  const index = current.sessions.findIndex((session) => session.tabId === event.tabId);
  const sessions = [...current.sessions];
  if (event.type === "closed") {
    if (index !== -1) sessions.splice(index, 1);
  } else if (event.type === "failed") {
    const existing = sessions[index];
    if (existing) {
      sessions[index] = {
        ...existing,
        navStatus: {
          _tag: "LoadFailed",
          url: event.url,
          title: event.title,
          code: event.code,
          description: event.description,
          ...(event.download ? { download: event.download } : {}),
        },
        canGoBack: event.canGoBack ?? existing.canGoBack,
        canGoForward: event.canGoForward ?? existing.canGoForward,
        updatedAt: event.createdAt,
      };
    }
  } else {
    sessions[index === -1 ? sessions.length : index] = event.snapshot;
  }
  return { ...current, serverEpoch: event.serverEpoch, revision: event.revision, sessions };
}

const sameServerBrowserTabs = (previous: ServerBrowserTabs, next: ServerBrowserTabs) =>
  previous.loaded === next.loaded &&
  previous.tabs.length === next.tabs.length &&
  previous.tabs.every((tab, index) => tab === next.tabs[index]);

/**
 * A thread's preview tabs for the mobile clients: the server's list, kept current by its live
 * events. `label` names the client in atom labels.
 */
export function createThreadPreviewTabsAtoms<R, E>(
  preview: Pick<PreviewEnvironmentAtoms<R, E>, "list" | "events">,
  label: string,
) {
  const emptyTabsAtom = Atom.make(EMPTY_TABS).pipe(Atom.withLabel(`${label}-preview-tabs:empty`));

  const threadPreviewTabsAtom = Atom.family((threadKey: string) => {
    const ref = parseScopedThreadKey(threadKey);
    if (ref === null) return emptyTabsAtom;
    const listAtom = preview.list({
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId },
    });
    const eventsAtom = preview.events({ environmentId: ref.environmentId, input: {} });
    return Atom.make((get) => {
      let disposed = false;
      let sawLiveList = false;
      let state = EMPTY_TABS;
      // Lists can land after events they predate; replay newer events on each list.
      let list: PreviewListResult | null = null;
      let events: ReadonlyArray<PreviewEvent> = [];
      const publish = (next: ThreadPreviewTabs) => {
        if (next === state) return;
        state = next;
        get.setSelf(next);
      };
      const applyList = (result: PreviewListResult) => {
        if (list?.serverEpoch === result.serverEpoch && result.revision < list.revision) return;
        list = result;
        events = events.filter(
          (event) => event.serverEpoch === result.serverEpoch && event.revision > result.revision,
        );
        return events.reduce<ThreadPreviewTabs>(applyPreviewEvent, { ...result, listed: true });
      };
      get.addFinalizer(() => {
        disposed = true;
      });
      get.subscribe(listAtom, (result) => {
        if (!AsyncResult.isSuccess(result)) return;
        sawLiveList = true;
        const next = applyList(result.value);
        if (next) publish(next);
      });
      get.subscribe(eventsAtom, (result) => {
        if (!AsyncResult.isSuccess(result) || result.value.threadId !== ref.threadId) return;
        const event = result.value;
        if (list?.serverEpoch === event.serverEpoch && event.revision <= list.revision) return;
        events = [...events.slice(1 - MAX_REPLAY_EVENTS), event];
        // A restarted server resets revisions; only a fresh list is authoritative.
        if (state.serverEpoch !== null && event.serverEpoch !== state.serverEpoch) {
          get.refresh(listAtom);
          return;
        }
        publish(applyPreviewEvent(state, event));
      });
      get.mount(listAtom);
      get.mount(eventsAtom);
      const cached = get.once(listAtom);
      if (AsyncResult.isSuccess(cached)) state = applyList(cached.value) ?? state;
      if (!sawLiveList && !AsyncResult.isInitial(cached) && !cached.waiting) {
        queueMicrotask(() => {
          if (disposed || sawLiveList) return;
          const current = get.once(listAtom);
          if (!AsyncResult.isInitial(current) && !current.waiting) get.refresh(listAtom);
        });
      }
      return state;
    }).pipe(
      Atom.setIdleTTL(PREVIEW_TABS_IDLE_TTL_MS),
      Atom.withLabel(`${label}-preview-tabs:${threadKey}`),
    );
  });

  // A list or event that leaves the thread's server tabs as they were notifies no one, so the
  // thread screen does not re-render each time it reads the list again.
  const serverBrowserTabsAtom = Atom.family((threadKey: string) =>
    Atom.make((get): ServerBrowserTabs => {
      const tabs = get(threadPreviewTabsAtom(threadKey));
      return {
        tabs: tabs.sessions.filter((session) => session.runtime === "server"),
        loaded: tabs.listed,
      };
    }).pipe(Atom.withEquality(sameServerBrowserTabs), Atom.setIdleTTL(1_000)),
  );

  return {
    serverBrowserTabsAtom,
    serverBrowserTabCountAtom: Atom.family((threadKey: string) =>
      Atom.make((get) => get(serverBrowserTabsAtom(threadKey)).tabs.length),
    ),
    emptyServerBrowserTabsAtom: Atom.make<ServerBrowserTabs>({ tabs: [], loaded: false }),
    noServerBrowserTabsAtom: Atom.make(0),
  };
}

const PREVIEW_ERROR_CODE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  ERR_NAME_NOT_RESOLVED: msg("DNS address could not be found"),
  ERR_NAME_RESOLUTION_FAILED: msg("DNS address could not be found"),
  ERR_CONNECTION_REFUSED: msg("Connection refused"),
  // Another environment's localhost tab, when its tunnel or the port on that machine is unreachable.
  ERR_SOCKS_CONNECTION_FAILED: msg("Could not reach this port on the environment"),
  ERR_CONNECTION_RESET: msg("Connection was reset"),
  ERR_CONNECTION_CLOSED: msg("Connection was closed"),
  ERR_CONNECTION_TIMED_OUT: msg("Connection timed out"),
  ERR_INTERNET_DISCONNECTED: msg("No internet connection"),
  ERR_TIMED_OUT: msg("Connection timed out"),
  ERR_CERT_AUTHORITY_INVALID: msg("Certificate authority is not trusted"),
  ERR_CERT_COMMON_NAME_INVALID: msg("Certificate hostname mismatch"),
  ERR_CERT_DATE_INVALID: msg("Certificate is expired or not yet valid"),
  ERR_TOO_MANY_REDIRECTS: msg("Too many redirects"),
});

/** A browser error code such as ERR_CONNECTION_REFUSED, in words. */
export function describePreviewError(description: string, resolve: M = mSource): string {
  const friendly = PREVIEW_ERROR_CODE_MESSAGES[description];
  if (friendly) return resolve(friendly);
  if (description.length > 0) return description;
  return resolve(msg("Network error"));
}

export interface PreviewLoadFailure {
  readonly url: string;
  /** The page's host, or the URL when it has none. */
  readonly host: string;
  /** What went wrong, in words. */
  readonly reason: string;
  /** The browser's own code, such as ERR_CONNECTION_REFUSED. */
  readonly errorLabel: string;
}

/** A page that failed to load, as the "This site can't be reached" page shows it. */
export function previewLoadFailure(
  navStatus: PreviewNavStatus,
  resolve: M = mSource,
): PreviewLoadFailure | null {
  // A download is a file the page could not show, not an unreachable site.
  if (navStatus._tag !== "LoadFailed" || navStatus.download) return null;
  let host = navStatus.url;
  try {
    host = new URL(navStatus.url).host || navStatus.url;
  } catch {}
  return {
    url: navStatus.url,
    host,
    reason: describePreviewError(navStatus.description, resolve),
    errorLabel:
      navStatus.description.length > 0
        ? navStatus.description
        : // oxlint-disable-next-line t3code/no-untranslated-copy -- a browser error code, as web shows it
          `ERR_${Math.abs(navStatus.code) || "FAILED"}`,
  };
}
