import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { runAtomCommand, settlePromise } from "@t3tools/client-runtime/state/runtime";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath } from "@t3tools/contracts/managedPolicy";
import {
  DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT,
  MAX_WORKFLOW_SKIPPED_RUNS_KEPT,
} from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";
import { useRef, useState } from "react";
import { Text, TextInput, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import {
  readEnvironmentScope,
  serverEnvironment,
  useEnvironmentScope,
} from "../../state/server.ts";
import { Button } from "../../ui/Button.tsx";
import { useTheme } from "../../ui/theme.ts";
import { parseSkippedRunsKept } from "./workflows.logic.ts";
import { workflowQueryError } from "./WorkflowStepCard.tsx";

/** Labs' companion to the Workflows switch: how many skipped runs one machine keeps. */
export function WorkflowSkippedRunsRow(props: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly config: EnvironmentServerConfig;
}) {
  const { environmentId, config } = props;
  const m = useMessages();
  const theme = useTheme();
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const kept = config.settings.workflowSkippedRunsKept;
  const policy = config.managedPolicy;
  const managed = isManagedSettingPath(policy, "workflowSkippedRunsKept");
  const editable = canWrite && !managed && !saving;
  const count = parseSkippedRunsKept(draft ?? String(kept));

  const write = async (next: number) => {
    if (pending.current || !readEnvironmentScope(environmentId, AuthSettingsWriteScope)) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    const completed = await settlePromise(() =>
      runAtomCommand(
        appAtomRegistry,
        serverEnvironment.updateSettings,
        { environmentId, input: { patch: { workflowSkippedRunsKept: next } } },
        { reportFailure: false },
      ),
    );
    pending.current = false;
    setSaving(false);
    if (completed._tag === "Failure") setError(workflowQueryError(completed.cause, m));
    else if (completed.value._tag === "Failure") {
      setError(workflowQueryError(completed.value.cause, m));
    } else setDraft(null);
  };

  return (
    <View
      layout={{ gap: 10, paddingLeft: 18, paddingRight: 18, paddingTop: 12, paddingBottom: 12 }}
    >
      <Text fontSize={16} color={theme.foreground}>
        {props.label}
      </Text>
      {managed ? (
        <Text fontSize={13} color={theme.secondary} numberOfLines={0}>
          {m(msg`Managed by ${{ organization: policy?.organization }}.`)}
        </Text>
      ) : null}
      {/* Keyed by the host's value, so a save or reset shows what the host now keeps. */}
      <TextInput
        key={kept}
        defaultValue={String(kept)}
        placeholder={m(msg("Skipped runs kept"))}
        onTextChanged={(change) => setDraft(change.text)}
        onBeforeTextChange={(edit) => (editable ? edit.proposedText : edit.text)}
      />
      {count === null ? (
        <Text fontSize={14} color={theme.danger} numberOfLines={0}>
          {m(msg`Enter a whole number from 0 to ${{ max: MAX_WORKFLOW_SKIPPED_RUNS_KEPT }}.`)}
        </Text>
      ) : null}
      <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button
          compact
          label={m(msg({ context: "verb, confirm button" })`Save`)}
          disabled={!editable || count === null || count === kept}
          onPress={() => {
            if (count !== null) void write(count);
          }}
        />
        {kept === DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT ? null : (
          <Button
            compact
            tone="text"
            label={m(msg("Reset skipped runs kept to default"))}
            disabled={!editable}
            onPress={() => void write(DEFAULT_WORKFLOW_SKIPPED_RUNS_KEPT)}
          />
        )}
      </View>
      {error === null ? null : (
        <Text fontSize={14} color={theme.danger} numberOfLines={0}>
          {error}
        </Text>
      )}
    </View>
  );
}
