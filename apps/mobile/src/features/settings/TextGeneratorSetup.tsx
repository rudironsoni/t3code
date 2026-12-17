import { useAtomValue } from "@effect/atom-react";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import {
  deriveAvailableInstanceId,
  deriveInstanceId,
} from "@t3tools/client-runtime/provider-instance-ids";
import {
  AuthProvidersManageScope,
  ProviderInstanceId,
  TextGeneratorConfig,
  TextGeneratorKind,
  type ServerProvider,
  type ServerSettings,
  type TextGeneratorModel,
} from "@t3tools/contracts";
import { Option, Schema } from "effect";
import { part, plural, T, useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListRow } from "../../components/ui/ListRow";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { CatalogPicker } from "./CatalogPicker";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { SetupChoice, SetupField, SetupSheet, useSetupAction } from "./ProviderSetupControls";
import { SettingsSection } from "./components/SettingsSection";
import type { SettingsTarget } from "./settings-environment-filter";

const decodeTextGenerator = Schema.decodeUnknownOption(TextGeneratorConfig);
const isTextGeneratorKind = Schema.is(TextGeneratorKind);

export function TextGeneratorSetup({
  environment,
  settings,
  providers,
}: {
  readonly environment: SettingsTarget;
  readonly settings: ServerSettings;
  readonly providers: ReadonlyArray<ServerProvider>;
}) {
  const gt = useGT();
  const [editor, setEditor] = useState<{ id?: ProviderInstanceId } | null>(null);
  const entries = Object.entries(settings.textGenerators);
  const ids = new Set([
    ...entries.map(([id]) => id),
    ...Object.keys(settings.providerInstances ?? {}),
    ...providers.map((provider) => provider.instanceId),
    // Selections share ids with provider instances, so a driver's default instance is taken too.
    ...providerClients.definitions.map((definition) => definition.driverKind),
  ]);
  const selected = editor?.id ? settings.textGenerators[editor.id] : undefined;
  return (
    <SettingsSection
      title={gt`Text generators`}
      footer={gt`Connect a model API for text generation tasks.`}
    >
      {entries.map(([id, config], index) => (
        <View key={id} className={index > 0 ? "border-t border-border-subtle" : undefined}>
          <ListRow
            label={config.label ?? config.baseUrl}
            description={
              config.enabled ? (config.label ? config.baseUrl : undefined) : gt`Turned off`
            }
            icon="text.alignleft"
            onPress={() => setEditor({ id: ProviderInstanceId.make(id) })}
          />
        </View>
      ))}
      <View className={entries.length > 0 ? "border-t border-border-subtle" : undefined}>
        <ListRow label={gt`Add text generator`} icon="plus" onPress={() => setEditor({})} />
      </View>
      {editor && (!editor.id || selected) ? (
        <TextGeneratorForm
          environment={environment}
          id={editor.id}
          saved={selected}
          ids={ids}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </SettingsSection>
  );
}

function TextGeneratorForm({
  environment,
  id,
  saved,
  ids,
  onClose,
}: {
  readonly environment: SettingsTarget;
  readonly id?: ProviderInstanceId;
  readonly saved?: TextGeneratorConfig;
  readonly ids: ReadonlySet<string>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  const update = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });
  const list = useAtomCommand(serverEnvironment.listTextGeneratorModels, { reportFailure: false });
  const canList = useAtomValue(
    serverEnvironment.listTextGeneratorModels.permissionAtom(environmentId),
  );
  const acceptsUpdates =
    useAtomValue(serverEnvironment.configValueAtom(environmentId))?.environment.capabilities
      .textGeneratorUpdates === true;
  const { pending, run } = useSetupAction();
  const [label, setLabel] = useState(saved?.label ?? "");
  const [kind, setKind] = useState<TextGeneratorKind>(saved?.kind ?? "openaiCompatible");
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? "");
  const [key, setKey] = useState("");
  const [enabled, setEnabled] = useState(saved?.enabled ?? true);
  const [models, setModels] = useState<ReadonlyArray<TextGeneratorModel> | null>(null);
  const keepKey = saved?.baseUrl === baseUrl.trim() && saved.kind === kind;
  const result = decodeTextGenerator({
    kind,
    ...(label.trim() ? { label: label.trim() } : {}),
    baseUrl: baseUrl.trim(),
    apiKey: key.trim() || (keepKey ? saved.apiKey : ""),
    enabled,
  });

  function save(generatorId: ProviderInstanceId, config: TextGeneratorConfig | null) {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    // `{ update }` cannot bring back a generator another client removed; older servers reject it.
    const entry = config && saved && acceptsUpdates ? { update: config } : config;
    return run(() =>
      update({ environmentId, input: { patch: { textGenerators: { [generatorId]: entry } } } }),
    ).then((updated) => {
      if (updated) onClose();
    });
  }

  return (
    <SetupSheet
      title={saved ? gt`Edit text generator` : gt`Add text generator`}
      onClose={onClose}
      dismissDisabled={pending}
    >
      <SettingsSection title={gt`Connection`}>
        <View className="gap-3 px-4 py-4">
          <SetupChoice
            label={gt`API type`}
            value={kind}
            options={[
              { value: "openaiCompatible", label: gt`OpenAI-compatible` },
              { value: "anthropic", label: "Anthropic" },
            ]}
            disabled={pending}
            onChange={(next) => {
              if (isTextGeneratorKind(next)) setKind(next);
            }}
          />
          <SetupField
            label={gt`Display name`}
            value={label}
            onChangeText={setLabel}
            editable={!pending}
          />
          <SetupField
            label={gt`Base URL`}
            value={baseUrl}
            onChangeText={setBaseUrl}
            editable={!pending}
            keyboardType="url"
          />
          <SetupField
            label={gt`API key`}
            value={key}
            placeholder={keepKey && saved.apiKey ? gt`Credential saved` : undefined}
            secureTextEntry
            editable={!pending}
            onChangeText={setKey}
          />
        </View>
        <SettingsSwitchRow
          label={gt`Enabled`}
          value={enabled}
          disabled={pending}
          onValueChange={setEnabled}
        />
      </SettingsSection>
      {baseUrl.trim() && Option.isNone(result) ? (
        <Text className="text-danger">{gt`Enter a valid HTTP or HTTPS base URL.`}</Text>
      ) : null}
      <Button
        label={saved ? gt`Save changes` : gt`Add text generator`}
        tone="primary"
        fullWidth
        loading={pending}
        disabled={Option.isNone(result)}
        onPress={() => {
          if (Option.isNone(result)) return;
          const generatorId =
            id ??
            ProviderInstanceId.make(
              deriveAvailableInstanceId(
                (name) => deriveInstanceId("text", name) || "text",
                label,
                ids,
              ),
            );
          void save(generatorId, result.value);
        }}
      />
      {id && saved ? (
        <>
          {canList ? (
            <SettingsSection title={gt`Models`}>
              <ListActionRow
                label={gt`Load models`}
                icon="text.alignleft"
                disabled={pending || !saved.enabled}
                onPress={() => {
                  void run(() => list({ environmentId, input: { id, refresh: true } })).then(
                    (listed) => {
                      if (listed) setModels(listed.models);
                    },
                  );
                }}
              />
            </SettingsSection>
          ) : null}
          {canList && models && saved.enabled ? (
            <CatalogPicker
              items={models}
              value=""
              disabled={pending}
              title={gt`Test a model`}
              onChange={(model) => {
                void run(() =>
                  list({ environmentId, input: { id, model: model.id, test: true } }),
                ).then((tested) => {
                  if (tested?.testedModel) {
                    Dialog.alert(gt`Model answered`, tested.testedModel);
                  }
                });
              }}
              searchLabel={gt`Search models`}
              placeholder={gt`Search models`}
              empty={<T>No models found.</T>}
              showAllLabel={(count) =>
                gt`${plural({ count }, { one: part`Show all ${{ count }} models`, other: part`Show all ${{ count }} models` })}`
              }
            />
          ) : null}
          <SettingsSection>
            <ListActionRow
              label={gt`Remove text generator`}
              icon="trash"
              tone="danger"
              disabled={pending}
              onPress={() => {
                Dialog.alert(gt`Remove text generator?`, saved.label ?? saved.baseUrl, [
                  { text: gt`Cancel`, style: "cancel" },
                  { text: gt`Remove`, style: "destructive", onPress: () => void save(id, null) },
                ]);
              }}
            />
          </SettingsSection>
        </>
      ) : null}
    </SetupSheet>
  );
}
