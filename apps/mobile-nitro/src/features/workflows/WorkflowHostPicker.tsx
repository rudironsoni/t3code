import { useAtomValue } from "@effect/atom-react";
import { connectionCatalogDisplayUrl } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { workflowHostLabel } from "./workflows.logic.ts";

export interface WorkflowHost {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly address: string | null;
  readonly connected: boolean;
}

/** Every environment this device knows, as apps/mobile's useEnvironments lists them. */
export function useWorkflowHosts(): ReadonlyArray<WorkflowHost> {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  return [...presentations].map(([environmentId, presentation]) => ({
    environmentId,
    label: presentation.entry.target.label,
    address: connectionCatalogDisplayUrl(presentation.entry),
    connected: presentation.connection.phase === "connected",
  }));
}

/** apps/mobile's useWorkflowHost: the chosen host, or the first one when none is chosen. */
export function useWorkflowHost(selected: EnvironmentId | undefined) {
  const hosts = useWorkflowHosts();
  return {
    hosts,
    host:
      selected === undefined
        ? hosts[0]
        : hosts.find((candidate) => candidate.environmentId === selected),
  };
}

export function WorkflowPickerChip(props: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      layout={{
        height: 32,
        paddingLeft: 12,
        paddingRight: 12,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: 1,
      }}
      style={{
        background: props.selected ? theme.primary : theme.subtle,
        borderColor: props.selected ? theme.primary : theme.subtle,
        cornerRadius: 16,
      }}
    >
      <Text
        fontSize={12}
        fontWeight="medium"
        color={props.selected ? theme.primaryForeground : theme.muted}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}

/** apps/mobile's WorkflowHostPicker: hidden while there is only the one host to pick. */
export function WorkflowHostPicker(props: {
  readonly hosts: ReadonlyArray<WorkflowHost>;
  readonly selected: EnvironmentId | undefined;
  readonly onSelect: (environmentId: EnvironmentId) => void;
}) {
  if (props.hosts.length === 0 || (props.hosts.length === 1 && props.selected !== undefined)) {
    return null;
  }
  return (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {props.hosts.map((host) => (
        <WorkflowPickerChip
          key={host.environmentId}
          label={workflowHostLabel(host, props.hosts)}
          selected={host.environmentId === props.selected}
          onPress={() => props.onSelect(host.environmentId)}
        />
      ))}
    </View>
  );
}

export function NoWorkflowHost() {
  const m = useMessages();
  return (
    <ListMessage
      icon="point.3.connected.trianglepath.dotted"
      title={m(msg("No environment connected"))}
      detail={m(msg("Connect or select an environment to manage workflows."))}
    />
  );
}
