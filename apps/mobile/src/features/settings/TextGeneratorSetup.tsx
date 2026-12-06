import { useAtomValue } from "@effect/atom-react";
import {
  newTextGeneratorId,
  planTextGenerator,
  textGeneratorPatch,
} from "@t3tools/client-runtime/provider-setup";
import {
  AuthProvidersManageScope,
  ProviderInstanceId,
  TextGeneratorKind,
  type ServerProvider,
  type ServerSettings,
  type TextGeneratorConfig,
  type TextGeneratorModel,
} from "@t3tools/contracts";
import { Option, Schema } from "effect";
import { part, plural, T, useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListInputRow } from "../../components/ui/ListInputRow";
import { ListRow } from "../../components/ui/ListRow";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { CatalogPicker } from "./CatalogPicker";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { SetupChoice, SetupSheet, useSetupAction } from "./ProviderSetupControls";
import { SettingsSection } from "./components/SettingsSection";
import type { SettingsTarget } from "./settings-environment-filter";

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
          newId={(label) => newTextGeneratorId(label, settings, providers)}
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
  newId,
  onClose,
}: {
  readonly environment: SettingsTarget;
  readonly id?: ProviderInstanceId;
  readonly saved?: TextGeneratorConfig;
  readonly newId: (label: string) => ProviderInstanceId;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  // A failure's cause can hold the typed key, so it's shown here and not logged.
  const update = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
    reportDefect: false,
  });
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
  const result = planTextGenerator({ saved, kind, label, baseUrl, apiKey: key, enabled });

  function save(generatorId: ProviderInstanceId, config: TextGeneratorConfig | null) {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    const entry =
      config && textGeneratorPatch(config, { editing: saved !== undefined, acceptsUpdates });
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
      <SettingsSection title={gt`Connection`} separated>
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
        <ListInputRow
          label={gt`Display name`}
          value={label}
          onChangeText={setLabel}
          disabled={pending}
        />
        <ListInputRow
          label={gt`Base URL`}
          value={baseUrl}
          onChangeText={setBaseUrl}
          disabled={pending}
          keyboard="url"
          placeholder="https://"
        />
        <ListInputRow
          label={gt`API key`}
          secret
          stored={keepKey && saved.apiKey !== ""}
          // iOS offers to save a masked field that leaves the screen with text in it.
          value={pending && Platform.OS === "ios" ? "" : key}
          disabled={pending}
          onChangeText={setKey}
        />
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
          void save(id ?? newId(label), result.value);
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
