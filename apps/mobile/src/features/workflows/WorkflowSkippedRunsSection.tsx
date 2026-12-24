import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import {
  DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT,
  MAX_WORKFLOW_SKIPPED_RUNS_KEPT,
} from "@t3tools/contracts/settings";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentsWithScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import { workflowHostLabel } from "./WorkflowHostPicker";

/** Labs' companion to the Workflows switch: retention for each machine that runs workflows. */
export function WorkflowSkippedRunsSection() {
  const gt = useGT();
  const { environments } = useEnvironments();
  const running = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" &&
      environment.serverConfig?.settings.workflowsEnabled === true,
  );
  const writable = useEnvironmentsWithScope(running, AuthSettingsWriteScope);
  if (running.length === 0) return null;
  return (
    <View className="gap-3">
      <SettingsSection title={gt`Skipped runs kept`}>
        {running.map((environment) => (
          <SkippedRunsRow
            key={environment.environmentId}
            environment={environment}
            label={workflowHostLabel(environment, running)}
            writable={writable.has(environment.environmentId)}
          />
        ))}
      </SettingsSection>
      <Text className="px-2 text-sm text-foreground-muted">
        {gt`The number of skipped runs to keep per workflow. Runs that did work are always kept.`}
      </Text>
    </View>
  );
}

function SkippedRunsRow(props: {
  readonly environment: EnvironmentPresentation;
  readonly label: string;
  readonly writable: boolean;
}) {
  const { environment } = props;
  const gt = useGT();
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "workflowSkippedRunsKept update",
    reportFailure: true,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const policy = environment.serverConfig?.managedPolicy;
  const managed = isManagedSettingPath(policy, "workflowSkippedRunsKept");
  const kept = environment.serverConfig?.settings.workflowSkippedRunsKept;
  if (kept === undefined) return null;
  const enabled = props.writable && !managed;
  const value = draft ?? String(kept);
  const count = /^\d+$/.test(value) ? Number(value) : NaN;
  const valid = count >= 0 && count <= MAX_WORKFLOW_SKIPPED_RUNS_KEPT;
  const write = (next: number) => {
    setDraft(null);
    void updateSettings({
      environmentId: environment.environmentId,
      input: { patch: { workflowSkippedRunsKept: next } },
    });
  };
  return (
    <View className="gap-2 px-4 py-3">
      <Text className="text-base text-foreground">{props.label}</Text>
      {managed ? (
        <Text className="text-sm text-foreground-muted">
          {gt`Managed by ${{ organization: policy?.organization }}.`}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={gt`Skipped runs kept`}
        editable={enabled}
        keyboardType="number-pad"
        value={value}
        onChangeText={setDraft}
      />
      {valid ? null : (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {gt`Enter a whole number from 0 to ${{ max: MAX_WORKFLOW_SKIPPED_RUNS_KEPT }}.`}
        </Text>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={gt({ context: "verb, confirm button" })`Save`}
          disabled={!enabled || !valid || count === kept}
          onPress={() => write(count)}
        />
        {kept === DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT ? null : (
          <Button
            label={gt`Reset skipped runs kept to default`}
            tone="text"
            disabled={!enabled}
            onPress={() => write(DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT)}
          />
        )}
      </View>
    </View>
  );
}
