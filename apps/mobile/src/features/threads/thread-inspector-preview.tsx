import { useIsFocused, type StaticScreenProps } from "@react-navigation/native";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ReactNode, use } from "react";
import { View } from "react-native";

import { BrowserPreviewScreen } from "../browser/BrowserPreviewRouteScreen";
import { LocalPreviewScreen } from "../browser/LocalPreviewRouteScreen";
import { DevicePreviewScreen } from "../devices/DevicePreviewRouteScreen";
import { ThreadTerminalPane } from "../terminal/ThreadTerminalRouteScreen";
import { InspectorMaximizeContext } from "../layout/inspector-bar-store";
import {
  WorkspaceContentWidthContext,
  WorkspaceSettledContentWidthContext,
} from "../layout/workspace-content-width";
import { PullRequestPane } from "../pull-requests/PullRequestPane";
import {
  ThreadInspectorNavigationContext,
  type ThreadInspectorTarget,
} from "./thread-inspector-navigation";
import { linkedThreadRouteParams } from "./linkedThreadRoute";
import { LinkedThreadView } from "./LinkedThreadSheet";
import type { ThreadInspectorPresentation } from "./thread-inspector-header";
import { ThreadPreviewRoute } from "./thread-preview-route";

/** A thread shown beside or over the workspace does not take the workspace's content width. */
export function InspectorContentScope({ children }: { readonly children: ReactNode }) {
  return (
    <WorkspaceContentWidthContext value={null}>
      <WorkspaceSettledContentWidthContext value={null}>
        {children}
      </WorkspaceSettledContentWidthContext>
    </WorkspaceContentWidthContext>
  );
}

export function ThreadInspectorPreview(props: {
  readonly target: ThreadInspectorTarget;
  readonly onBack?: () => void;
  readonly onClose: () => void;
  readonly onOpen: (target: ThreadInspectorTarget) => void;
  readonly renderThread: (
    props: StaticScreenProps<{ readonly environmentId: string; readonly threadId: string }> & {
      readonly inspectorPresentation: ThreadInspectorPresentation;
    },
  ) => ReactNode;
}) {
  const focused = useIsFocused();
  // A maximized panel is restored before a pane opened from a list goes back to it.
  const panelMaximize = use(InspectorMaximizeContext);
  const onBack = props.onBack && (panelMaximize?.maximized ? panelMaximize.toggle : props.onBack);
  const { target } = props;
  const routeParams = { environmentId: target.environmentId, threadId: target.threadId };
  // A change request stays mounted, so commenting on its diff doesn't lose the place in it.
  if (target.type === "pullRequest" && target.pullRequest) {
    const { pullRequest } = target;
    return (
      <InspectorContentScope>
        <PullRequestPane
          key={JSON.stringify([
            pullRequest.environmentId,
            pullRequest.projectId,
            pullRequest.host,
            pullRequest.repository,
            pullRequest.number,
          ])}
          params={pullRequest}
          thread={{
            environmentId: EnvironmentId.make(target.environmentId),
            threadId: ThreadId.make(target.threadId),
          }}
        />
      </InspectorContentScope>
    );
  }
  if (!focused) return null;
  return (
    <ThreadInspectorNavigationContext value={props.onOpen}>
      <InspectorContentScope>
        {target.type === "localPreview" && target.url ? (
          <LocalPreviewScreen
            key={`${target.environmentId}:${target.url}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            url={target.url}
            onClose={props.onClose}
            inPane
          />
        ) : target.type === "linkedThread" && target.linked ? (
          <LinkedThread
            key={`${target.linked.viaEnvironmentId}:${target.environmentId}:${target.threadId}`}
            thread={target}
            linked={target.linked}
            onBack={onBack}
          />
        ) : target.type === "device" ? (
          <DevicePreviewScreen
            key={`${target.environmentId}:${target.threadId}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            threadId={ThreadId.make(target.threadId)}
            initialDeviceKey={target.deviceKey}
            onClose={props.onClose}
            inPane
          />
        ) : target.type === "terminal" ? (
          <ThreadTerminalPane
            key={`${target.environmentId}:${target.threadId}`}
            params={{
              ...routeParams,
              ...(target.terminalId ? { terminalId: target.terminalId } : {}),
            }}
            pane={{
              onClose: props.onClose,
              onSelectTerminal: (terminalId) => props.onOpen({ ...target, terminalId }),
            }}
          />
        ) : target.type === "browser" ? (
          <BrowserPreviewScreen
            key={`${target.environmentId}:${target.threadId}`}
            environmentId={EnvironmentId.make(target.environmentId)}
            threadId={ThreadId.make(target.threadId)}
            initialTabId={target.tabId ?? null}
            onClose={props.onClose}
            inPane
          />
        ) : (
          <View className="flex-1 bg-screen">
            <ThreadPreviewRoute environmentId={target.environmentId} threadId={target.threadId}>
              {(route) =>
                props.renderThread({
                  route,
                  inspectorPresentation: { inPane: true, ...(onBack ? { onBack } : {}) },
                })
              }
            </ThreadPreviewRoute>
          </View>
        )}
      </InspectorContentScope>
    </ThreadInspectorNavigationContext>
  );
}

/** A linked environment's read-only thread in the inspector. */
function LinkedThread(props: {
  readonly thread: Pick<ThreadInspectorTarget, "environmentId" | "threadId">;
  readonly linked: NonNullable<ThreadInspectorTarget["linked"]>;
  readonly onBack?: () => void;
}) {
  const params = linkedThreadRouteParams(
    {
      environmentId: EnvironmentId.make(props.thread.environmentId),
      threadId: ThreadId.make(props.thread.threadId),
    },
    {
      viaEnvironmentId: EnvironmentId.make(props.linked.viaEnvironmentId),
      label: props.linked.label,
    },
    props.linked.title ?? null,
  );
  return (
    <LinkedThreadView
      target={{
        viaEnvironmentId: EnvironmentId.make(params.viaEnvironmentId),
        environmentId: EnvironmentId.make(params.environmentId),
        threadId: ThreadId.make(params.threadId),
        label: params.label,
        title: params.title ?? null,
      }}
      presentation={{ inPane: true, ...(props.onBack ? { onBack: props.onBack } : {}) }}
    />
  );
}
