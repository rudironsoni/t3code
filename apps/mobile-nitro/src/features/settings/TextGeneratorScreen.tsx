import { useAtomValue } from "@effect/atom-react";
import {
  newTextGeneratorId,
  planTextGenerator,
  textGeneratorPatch,
} from "@t3tools/client-runtime/provider-setup";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  AuthProvidersManageScope,
  ProviderInstanceId,
  type ServerSettings,
  type TextGeneratorConfig,
  type TextGeneratorKind,
  type TextGeneratorModel,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { msg } from "gt-i18n";
import { useState } from "react";
import { useNavigation, useRoute } from "nitro-ui-navigation";
import type { StackNavigationProp } from "nitro-ui-navigation";

import { useMessages } from "../../i18n/messages.ts";
import type { SettingsRoutes } from "../../routes.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import {
  readEnvironmentScope,
  serverEnvironment,
  useEnvironmentScope,
} from "../../state/server.ts";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { useTheme } from "../../ui/theme.ts";
import { alert, confirmAlert } from "../../ui/uikit.ts";
import { ActionRow, FieldRow, Note, SettingsPage, TextBlock, ToggleRow } from "./controls.tsx";
import type { SettingsTarget } from "./EnvironmentPicker.tsx";
import {
  ChoiceValueRow,
  MissingTarget,
  useSetupAction,
  useTarget,
} from "./ProviderSetupScreens.tsx";

type Navigation = StackNavigationProp<SettingsRoutes>;

/** The Providers page section listing an environment's text generators. */
export function TextGeneratorsSection(props: {
  readonly target: SettingsTarget;
  readonly settings: ServerSettings;
}) {
  const m = useMessages();
  const navigation = useNavigation<Navigation>();
  const { environmentId } = props.target;
  return (
    <GroupedSection
      title={m(msg("Text generators"))}
      footer={m(msg("Connect a model API for text generation tasks."))}
    >
      {Object.entries(props.settings.textGenerators).map(([id, config]) => (
        <GroupedRow
          key={id}
          icon="text.alignleft"
          title={config.label ?? config.baseUrl}
          {...(config.enabled
            ? config.label
              ? { subtitle: config.baseUrl }
              : {}
            : { subtitle: m(msg("Turned off")) })}
          chevron
          onPress={() =>
            navigation.navigate("TextGenerator", {
              environmentId,
              id: ProviderInstanceId.make(id),
            })
          }
        />
      ))}
      <GroupedRow
        icon="plus"
        title={m(msg("Add text generator"))}
        chevron
        onPress={() => navigation.navigate("TextGenerator", { environmentId, id: null })}
      />
    </GroupedSection>
  );
}

export function TextGeneratorScreen() {
  const m = useMessages();
  const { environmentId, id } = useRoute().params as SettingsRoutes["TextGenerator"];
  const target = useTarget(environmentId);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  if (target === undefined || !settings) {
    return <MissingTarget />;
  }
  if (!canManage) {
    return (
      <SettingsPage lazy>
        <Note>
          {m(
            msg`This session can view ${{ environment: target.label }}'s providers but can't change their settings.`,
          )}
        </Note>
      </SettingsPage>
    );
  }
  const saved = id === null ? undefined : settings.textGenerators[id];
  if (id !== null && saved === undefined) {
    return (
      <SettingsPage lazy>
        <Note tone="danger">{m(msg("This text generator no longer exists."))}</Note>
      </SettingsPage>
    );
  }
  return (
    <TextGeneratorForm
      key={id ?? "new"}
      target={target}
      settings={settings}
      id={id}
      saved={saved}
    />
  );
}

function TextGeneratorForm(props: {
  readonly target: SettingsTarget;
  readonly settings: ServerSettings;
  readonly id: ProviderInstanceId | null;
  readonly saved: TextGeneratorConfig | undefined;
}) {
  const { target, id, saved } = props;
  const { environmentId } = target;
  const m = useMessages();
  const theme = useTheme();
  const navigation = useNavigation<Navigation>();
  const providers =
    useAtomValue(environmentPresentations.providersByEnvironmentAtom).get(environmentId) ?? [];
  const canList = useAtomValue(
    serverEnvironment.listTextGeneratorModels.permissionAtom(environmentId),
  );
  const { pending, run } = useSetupAction();
  const [label, setLabel] = useState(saved?.label ?? "");
  const [kind, setKind] = useState<TextGeneratorKind>(saved?.kind ?? "openaiCompatible");
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(saved?.enabled ?? true);
  const [models, setModels] = useState<ReadonlyArray<TextGeneratorModel> | null>(null);
  const keepKey = saved?.baseUrl === baseUrl.trim() && saved.kind === kind;
  const config = planTextGenerator({ saved, kind, label, baseUrl, apiKey, enabled });
  const acceptsUpdates = target.serverConfig.environment.capabilities.textGeneratorUpdates === true;

  const save = (generatorId: ProviderInstanceId, next: TextGeneratorConfig | null) => {
    if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    const entry =
      next === null ? null : textGeneratorPatch(next, { editing: id !== null, acceptsUpdates });
    // A failure's cause can hold the typed key, so it isn't logged.
    void run(() =>
      runAtomCommand(
        appAtomRegistry,
        serverEnvironment.updateSettings,
        { environmentId, input: { patch: { textGenerators: { [generatorId]: entry } } } },
        { reportFailure: false, reportDefect: false },
      ),
    ).then((updated) => {
      if (updated !== null) navigation.goBack();
    });
  };
  const list = (input: { readonly model?: string; readonly test?: boolean }) =>
    id === null
      ? Promise.resolve(null)
      : run(() =>
          runAtomCommand(
            appAtomRegistry,
            serverEnvironment.listTextGeneratorModels,
            { environmentId, input: { id, ...(input.test ? input : { refresh: true }) } },
            { reportFailure: false, reportDefect: false },
          ),
        );

  return (
    <SettingsPage lazy>
      <GroupedSection title={m(msg("Connection"))} separated>
        <ChoiceValueRow
          label={m(msg("API type"))}
          value={kind}
          options={[
            { value: "openaiCompatible", label: m(msg("OpenAI-compatible")) },
            { value: "anthropic", label: "Anthropic" },
          ]}
          disabled={pending}
          onChange={(next) => {
            if (next === "openaiCompatible" || next === "anthropic") setKind(next);
          }}
        />
        <FieldRow
          label={m(msg("Display name"))}
          defaultValue={label}
          disabled={pending}
          onChange={setLabel}
        />
        <FieldRow
          label={m(msg("Base URL"))}
          defaultValue={baseUrl}
          verbatim
          placeholder="https://"
          disabled={pending}
          onChange={setBaseUrl}
        />
        <FieldRow
          label={m(msg("API key"))}
          defaultValue={apiKey}
          secret
          stored={keepKey && saved.apiKey !== ""}
          disabled={pending}
          onChange={setApiKey}
        />
        <ToggleRow
          title={m(msg("Enabled"))}
          value={enabled}
          disabled={pending}
          onChange={setEnabled}
        />
      </GroupedSection>
      {baseUrl.trim() && Option.isNone(config) ? (
        <Note tone="danger">{m(msg("Enter a valid HTTP or HTTPS base URL."))}</Note>
      ) : null}
      <Button
        label={saved ? m(msg("Save changes")) : m(msg("Add text generator"))}
        tone="primary"
        fullWidth
        disabled={pending || Option.isNone(config)}
        onPress={() => {
          if (Option.isNone(config)) return;
          save(id ?? newTextGeneratorId(label, props.settings, providers), config.value);
        }}
      />
      {id !== null && saved ? (
        <>
          {canList ? (
            <GroupedSection title={m(msg("Models"))}>
              <ActionRow
                icon="text.alignleft"
                title={m(msg("Load models"))}
                busy={pending}
                disabled={!saved.enabled}
                onPress={() =>
                  void list({}).then((listed) => {
                    if (listed) setModels(listed.models);
                  })
                }
              />
              {models && saved.enabled ? (
                models.length > 0 ? (
                  models.map((model) => (
                    <GroupedRow
                      key={model.id}
                      icon="play.fill"
                      title={model.name}
                      {...(model.name === model.id ? {} : { subtitle: model.id })}
                      detail={m(msg("Test a model"))}
                      disabled={pending}
                      onPress={() =>
                        void list({ model: model.id, test: true }).then((tested) => {
                          if (tested?.testedModel) {
                            alert(m(msg("Model answered")), tested.testedModel);
                          }
                        })
                      }
                    />
                  ))
                ) : (
                  <TextBlock lines={[m(msg("No models found."))]} />
                )
              ) : null}
            </GroupedSection>
          ) : null}
          <GroupedSection>
            <GroupedRow
              icon="trash"
              title={m(msg("Remove text generator"))}
              tint={theme.danger}
              disabled={pending}
              onPress={() =>
                void confirmAlert({
                  title: m(msg("Remove text generator?")),
                  message: saved.label ?? saved.baseUrl,
                  confirmTitle: m(msg("Remove")),
                  destructive: true,
                }).then((confirmed) => {
                  if (confirmed) save(id, null);
                })
              }
            />
          </GroupedSection>
        </>
      ) : null}
    </SettingsPage>
  );
}
