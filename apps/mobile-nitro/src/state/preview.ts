import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { PREVIEW_STREAM_BASE_PATH } from "@t3tools/client-runtime/preview/server-browser-stream";
import { createPreviewEnvironmentAtoms } from "@t3tools/client-runtime/state/preview";
import {
  createThreadPreviewTabsAtoms,
  type ServerBrowserTabs,
} from "@t3tools/client-runtime/state/previewTabs";
import { createPreviewTunnelUrlReader } from "@t3tools/client-runtime/state/previewTunnel";
import { resolveDeviceHubAccess } from "@t3tools/client-runtime/state/deviceHubAccess";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { allowsPreviewTunnel } from "@t3tools/contracts/managedPolicy";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../connection/runtime.ts";
import { useMessages } from "../i18n/messages.ts";
import { appAtomRegistry } from "./registry.ts";
import { environmentSession, serverEnvironment } from "./server.ts";

// apps/mobile's state/preview.ts and state/previewTunnel.ts: the thread's server browser tabs, the
// stream's access and the local preview's tunnel URL.

export const previewEnvironment = createPreviewEnvironmentAtoms(connectionAtomRuntime);

const {
  serverBrowserTabsAtom,
  serverBrowserTabCountAtom,
  emptyServerBrowserTabsAtom,
  noServerBrowserTabsAtom,
} = createThreadPreviewTabsAtoms(previewEnvironment, "nitro");

export function useThreadServerBrowserTabs(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly enabled: boolean;
}): ServerBrowserTabs {
  return useAtomValue(
    input.enabled
      ? serverBrowserTabsAtom(
          scopedThreadKey({ environmentId: input.environmentId, threadId: input.threadId }),
        )
      : emptyServerBrowserTabsAtom,
  );
}

/** How many server browser tabs the thread has, for screens that only show the count. */
export function useThreadServerBrowserTabCount(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly enabled: boolean;
}): number {
  return useAtomValue(
    input.enabled
      ? serverBrowserTabCountAtom(
          scopedThreadKey({ environmentId: input.environmentId, threadId: input.threadId }),
        )
      : noServerBrowserTabsAtom,
  );
}

/** Whether the environment serves the streamed browser (apps/mobile's `serverBrowser` check). */
export function useServerBrowserEnabled(environmentId: EnvironmentId): boolean {
  return useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.environment.capabilities.serverBrowser === true,
  );
}

/** Whether the environment's preview tunnel is off, so its localhost cannot open on this device. */
export function useEnvironmentPreviewTunnelOff(environmentId: EnvironmentId): boolean {
  return useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config !== null && !allowsPreviewTunnel(config),
  );
}

export function readEnvironmentPreviewTunnelOff(environmentId: EnvironmentId): boolean {
  const config = appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId));
  return config !== null && !allowsPreviewTunnel(config);
}

// The earliest time the next access request may go out.
const previewStreamNotBeforeAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(0).pipe(Atom.withLabel(`nitro-preview-stream-retry:${environmentId}`)),
);

const previewStreamAccessAtom = Atom.family((environmentId: EnvironmentId) =>
  connectionAtomRuntime
    .atom((get) => {
      const prepared = Option.getOrNull(
        get(environmentSession.preparedConnectionValueAtom(environmentId)),
      );
      const notBefore = get(previewStreamNotBeforeAtom(environmentId));
      if (prepared === null) return Effect.never;
      const resolve = resolveDeviceHubAccess({ prepared, hubBasePath: PREVIEW_STREAM_BASE_PATH });
      // A recompute interrupts the wait, so only the newest retry resolves.
      const wait = notBefore - Date.now();
      return wait > 0 ? Effect.andThen(Effect.sleep(wait), resolve) : resolve;
    })
    .pipe(Atom.setIdleTTL(60_000), Atom.withLabel(`nitro-preview-stream-access:${environmentId}`)),
);

/** The stream's access for the environment, with its error text and ways to ask again. */
export function usePreviewStreamAccess(environmentId: EnvironmentId) {
  const atom = previewStreamAccessAtom(environmentId);
  const result = useAtomValue(atom);
  const refresh = useAtomRefresh(atom);
  const m = useMessages();
  const prepared = useAtomValue(environmentSession.preparedConnectionValueAtom(environmentId));
  const failure = result._tag === "Failure" ? Cause.squash(result.cause) : null;
  const error =
    failure === null
      ? null
      : failure instanceof Error
        ? (errorDisplayMessage(failure, m) ?? failure.message)
        : String(failure);
  const data = AsyncResult.getOrElse(result, () => null);
  return {
    access: data !== null && error === null && Option.isSome(prepared) ? data : null,
    error,
    refresh,
    /** Resolves fresh stream access once `delayMs` has passed. */
    retryAfter: (delayMs: number) =>
      appAtomRegistry.set(previewStreamNotBeforeAtom(environmentId), Date.now() + delayMs),
  };
}

/** The environment's tunnel WebSocket URL with a live media ticket, or null when unreachable. */
export const readPreviewTunnelUrl = createPreviewTunnelUrlReader({
  runtime: connectionAtomRuntime,
  registry: appAtomRegistry,
  preparedConnectionAtom: environmentSession.preparedConnectionValueAtom,
});
