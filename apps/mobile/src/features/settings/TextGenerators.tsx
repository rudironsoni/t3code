import { useAtomValue } from "@effect/atom-react";
import { providerInstanceFailureText } from "@t3tools/client-runtime/provider-instance-settings";
import type { ProvidersEnvironment } from "@t3tools/client-runtime/providers-matrix";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import {
  keepsTextGeneratorKey,
  nextTextGeneratorId,
  planTextGenerator,
} from "@t3tools/client-runtime/text-generators";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  TextGeneratorConfig,
  TextGeneratorKind,
  TextGeneratorModel,
} from "@t3tools/contracts/settings";
import * as Option from "effect/Option";
import { part, plural, T, useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Keyboard } from "react-native";

import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { ListInputRow } from "../../components/ui/ListInputRow";
import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { Sheet } from "../../components/ui/Sheet";
import { SheetFormScrollView } from "../../components/ui/SheetFormScrollView";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { CatalogPicker } from "./CatalogPicker";
import { SettingsSection } from "./components/SettingsSection";

// A failure's cause can hold the typed key, so it is shown and never logged.
const COMMAND_OPTIONS = { reportFailure: false, reportDefect: false };

type Editing = { readonly environmentId: EnvironmentId; readonly id: ProviderInstanceId | null };

/** The model APIs each environment can use for titles, commit messages and other short text. */
export function TextGenerators(props: {
  /** Those where this session can change providers. */
  readonly environments: ReadonlyArray<ProvidersEnvironment>;
}) {
  const gt = useGT();
  const [editing, setEditing] = useState<Editing | null>(null);
  const environments = props.environments.flatMap((environment) =>
    // A policy that restricts providers also turns text generators off.
    environment.config === null ||
    environment.config.managedPolicy?.limits?.providers?.allowedDrivers !== undefined
      ? []
      : [{ ...environment, config: environment.config }],
  );
  const open = environments.find(({ environmentId }) => environmentId === editing?.environmentId);
  const saved = editing?.id == null ? undefined : open?.config.settings.textGenerators[editing.id];
  return (
    <>
      {environments.map(({ environmentId, label, config }, index) => (
        <SettingsSection
          key={environmentId}
          title={
            environments.length === 1 ? gt`Text generators` : `${gt`Text generators`} · ${label}`
          }
          separated
          footer={
            index === environments.length - 1
              ? gt`Connect a model API for text generation tasks.`
              : undefined
          }
        >
          {Object.entries(config.settings.textGenerators).map(([id, generator]) => (
            <ListRow
              key={id}
              label={generator.label ?? generator.baseUrl}
              description={generator.label === undefined ? undefined : generator.baseUrl}
              detail={generator.enabled ? undefined : gt({ context: "setting state" })`Off`}
              onPress={() => setEditing({ environmentId, id: ProviderInstanceId.make(id) })}
            />
          ))}
          <ListActionRow
            icon="plus"
            label={gt`Add text generator`}
            onPress={() => setEditing({ environmentId, id: null })}
          />
        </SettingsSection>
      ))}
      {editing !== null && open !== undefined && (editing.id === null || saved !== undefined) ? (
        <TextGeneratorSheet
          key={`${editing.environmentId}:${editing.id}`}
          environment={open}
          id={editing.id}
          saved={saved}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

function TextGeneratorSheet({
  environment,
  id,
  saved,
  onClose,
}: {
  readonly environment: ProvidersEnvironment & {
    readonly config: NonNullable<ProvidersEnvironment["config"]>;
  };
  readonly id: ProviderInstanceId | null;
  readonly saved: TextGeneratorConfig | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, config, providers } = environment;
  const update = useAtomCommand(serverEnvironment.updateSettings, COMMAND_OPTIONS);
  const [form, setForm] = useState({
    kind: saved?.kind ?? ("openaiCompatible" as TextGeneratorKind),
    label: saved?.label ?? "",
    baseUrl: saved?.baseUrl ?? "",
    apiKey: "",
    enabled: saved?.enabled ?? true,
  });
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (patch: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...patch }));
    setProblem(null);
  };

  async function write(generatorId: ProviderInstanceId, next: TextGeneratorConfig | null) {
    if (running.current || !readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    running.current = true;
    Keyboard.dismiss();
    setSaving(true);
    setProblem(null);
    // An update can't bring back a generator removed meanwhile. Older servers only take the whole.
    const entry =
      next !== null &&
      saved !== undefined &&
      config.environment.capabilities.textGeneratorUpdates === true
        ? { update: next }
        : next;
    const result = await update({
      environmentId,
      input: { patch: { textGenerators: { [generatorId]: entry } } },
    });
    running.current = false;
    setSaving(false);
    if (result._tag === "Success") onClose();
    else setProblem(providerInstanceFailureText(result, m));
  }

  const kindRow = (kind: TextGeneratorKind, label: string) => (
    <ListChoiceRow
      key={kind}
      label={label}
      selected={form.kind === kind}
      disabled={saving}
      onPress={() => change({ kind })}
    />
  );
  return (
    <Sheet
      title={saved === undefined ? gt`Add text generator` : gt`Edit text generator`}
      fullHeight
      dismissDisabled={saving}
      confirm={{
        label: gt`Save`,
        loading: saving,
        onPress: () => {
          const planned = planTextGenerator(saved, form);
          if (Option.isNone(planned)) {
            setProblem(gt`Enter a valid HTTP or HTTPS base URL.`);
            return;
          }
          const base = form.kind === "anthropic" ? "anthropic" : "custom";
          void write(id ?? nextTextGeneratorId(base, config.settings, providers), planned.value);
        },
      }}
      onClose={onClose}
    >
      <SheetFormScrollView>
        <ListSection title={gt`API type`} separated>
          {kindRow("openaiCompatible", gt`OpenAI-compatible`)}
          {kindRow("anthropic", "Anthropic")}
        </ListSection>
        <ListSection separated problem={problem ?? undefined}>
          <ListInputRow
            label={gt`Display name`}
            value={form.label}
            keyboard="verbatim"
            disabled={saving}
            onChangeText={(label) => change({ label })}
          />
          <ListInputRow
            label={gt`Base URL`}
            placeholder={
              form.kind === "anthropic"
                ? "https://api.anthropic.com/v1"
                : "https://api.openai.com/v1"
            }
            value={form.baseUrl}
            keyboard="url"
            disabled={saving}
            onChangeText={(baseUrl) => change({ baseUrl })}
          />
          <ListInputRow
            label={gt`API key`}
            keyboard="verbatim"
            secret
            stored={keepsTextGeneratorKey(saved, form) && saved.apiKey !== ""}
            value={form.apiKey}
            saving={saving}
            disabled={saving}
            onChangeText={(apiKey) => change({ apiKey })}
          />
          <ListToggleRow
            label={gt({ context: "setting state" })`Enabled`}
            value={form.enabled}
            disabled={saving}
            onValueChange={(enabled) => change({ enabled })}
          />
        </ListSection>
        {id !== null && saved !== undefined ? (
          <>
            {saved.enabled ? (
              <TextGeneratorModels environmentId={environmentId} id={id} disabled={saving} />
            ) : null}
            <ListSection>
              <ListActionRow
                icon="trash"
                tone="danger"
                label={gt`Remove text generator`}
                disabled={saving}
                onPress={() =>
                  void Dialog.confirm({
                    title: gt`Remove text generator?`,
                    message: saved.label ?? saved.baseUrl,
                    confirmText: gt`Remove`,
                    destructive: true,
                    onConfirm: () => void write(id, null),
                  })
                }
              />
            </ListSection>
          </>
        ) : null}
      </SheetFormScrollView>
    </Sheet>
  );
}

/** What the saved generator lists. Tapping a model has it answer, which proves the key works. */
function TextGeneratorModels(props: {
  readonly environmentId: EnvironmentId;
  readonly id: ProviderInstanceId;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, id } = props;
  const allowed = useAtomValue(
    serverEnvironment.listTextGeneratorModels.permissionAtom(environmentId),
  );
  const list = useAtomCommand(serverEnvironment.listTextGeneratorModels, COMMAND_OPTIONS);
  const [models, setModels] = useState<ReadonlyArray<TextGeneratorModel> | null>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!allowed) return null;
  async function run<A>(command: () => Promise<AtomCommandResult<A, unknown>>): Promise<A | null> {
    setPending(true);
    setProblem(null);
    const result = await command();
    setPending(false);
    if (result._tag === "Success") return result.value;
    setProblem(providerInstanceFailureText(result, m));
    return null;
  }
  const load = async () => {
    const listed = await run(() => list({ environmentId, input: { id, refresh: true } }));
    if (listed !== null) setModels(listed.models);
  };
  const test = async (model: string) => {
    const tested = await run(() => list({ environmentId, input: { id, model, test: true } }));
    if (tested?.testedModel) Dialog.alert(gt`Model answered`, tested.testedModel);
  };
  return (
    <>
      <ListSection title={gt`Models`} problem={problem ?? undefined}>
        <ListActionRow
          icon="arrow.clockwise"
          label={gt`Load models`}
          loading={pending}
          disabled={props.disabled}
          onPress={() => void load()}
        />
      </ListSection>
      {models === null ? null : (
        <CatalogPicker
          items={models}
          value=""
          disabled={props.disabled || pending}
          title={gt`Test a model`}
          onChange={(model) => void test(model.id)}
          searchLabel={gt`Search models`}
          placeholder={gt`Search models`}
          empty={<T>No models found.</T>}
          showAllLabel={(count) =>
            gt`${plural({ count }, { one: part`Show all ${{ count }} models`, other: part`Show all ${{ count }} models` })}`
          }
        />
      )}
    </>
  );
}
