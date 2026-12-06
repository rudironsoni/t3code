import { useAtomValue } from "@effect/atom-react";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import {
  deriveAvailableInstanceId,
  deriveInstanceId,
} from "@t3tools/client-runtime/provider-instance-ids";
import {
  ACP_REGISTRY_SEARCH_QUERY_MAX_LENGTH,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  defaultInstanceIdForDriver,
  isManagedDriverAllowed,
  isManagedSettingPath,
  isSecretSetting,
  ProviderDriverKind,
  ProviderInstanceId,
  resolveOfficialAcpRegistryIconUrl,
  resolveProviderInstanceEnabled,
  type AcpRegistrySearchAgent,
  type ProviderInstanceConfig,
  type ProviderInstanceMutation,
  type ProviderSettingsFormAnnotation,
  type ServerProvider,
} from "@t3tools/contracts";
import { readCustomModelEntries, toCustomModelSetting } from "@t3tools/shared/model";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { Button } from "../../components/ui/Button";
import { ProviderIcon } from "../../components/ProviderIcon";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRow } from "../../components/ui/ListRow";
import { SettingsSection } from "./components/SettingsSection";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import type { SettingsTarget } from "./settings-environment-filter";
import { SetupChoice, SetupField, SetupSheet, useSetupAction } from "./ProviderSetupControls";
import { TextGeneratorSetup } from "./TextGeneratorSetup";

const ACP_REGISTRY = ProviderDriverKind.make("acpRegistry");
const BUILT_IN_REGISTRY_AGENTS = new Set(
  providerClients.definitions.flatMap((driver) => driver.acpRegistryAgentIds ?? []),
);

export function ProviderSetup({
  environment,
  providers,
  canManage,
  renderAccount,
  addClaude,
}: {
  readonly environment: SettingsTarget;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly canManage: boolean;
  readonly renderAccount: (provider: ServerProvider) => ReactNode;
  readonly addClaude: ReactNode;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const canPrepare = useAtomValue(
    serverEnvironment.prepareAcpRegistryAgent.permissionAtom(environmentId),
  );
  const canUninstall = useAtomValue(
    serverEnvironment.uninstallAcpRegistryManagedBinary.permissionAtom(environmentId),
  );
  const prepare = useAtomCommand(serverEnvironment.prepareAcpRegistryAgent, {
    reportFailure: false,
  });
  const uninstall = useAtomCommand(serverEnvironment.uninstallAcpRegistryManagedBinary, {
    reportFailure: false,
  });
  const mutate = useAtomCommand(serverEnvironment.mutateProviderInstance, { reportFailure: false });
  const { pending, run } = useSetupAction();
  const [selection, setSelection] = useState<
    | { kind: "provider"; instanceId: ProviderInstanceId }
    | { kind: "add" }
    | { kind: "registry" }
    | { kind: "create"; driver: ProviderDriverKind }
    | null
  >(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const policy = environment.serverConfig.managedPolicy;
  const drivers = providerClients.definitions.filter(
    (driver) =>
      driver.driverKind !== ACP_REGISTRY && isManagedDriverAllowed(policy, driver.driverKind),
  );
  const canBrowse =
    canManage && canRead && canPrepare && isManagedDriverAllowed(policy, ACP_REGISTRY);
  const registry = useEnvironmentQuery(
    selection?.kind === "registry" && canBrowse
      ? serverEnvironment.searchAcpRegistry({ environmentId, input: { query, limit: 24 } })
      : null,
  );
  const driverToAdd =
    selection?.kind === "create"
      ? drivers.find((driver) => driver.driverKind === selection.driver)
      : undefined;
  const canAdd = canManage && !!settings && (drivers.length > 0 || canBrowse);
  const listedProviders = providers.filter(
    (provider) =>
      provider.instanceId !== defaultInstanceIdForDriver(provider.driver) ||
      provider.driver === "codex" ||
      provider.driver === "claudeAgent" ||
      provider.enabled ||
      !!settings?.providerInstances?.[provider.instanceId],
  );
  const selectedId = selection?.kind === "provider" ? selection.instanceId : undefined;
  const selected = providers.find((provider) => provider.instanceId === selectedId);
  const stored = selectedId ? settings?.providerInstances?.[selectedId] : undefined;
  const registryAgents = registry.data?.agents.filter(
    (agent) => !BUILT_IN_REGISTRY_AGENTS.has(agent.id),
  );

  function providerName(provider: ServerProvider) {
    return provider.displayName ?? providerClients.get(provider.driver)?.label ?? provider.driver;
  }

  function providerStatus(provider: ServerProvider) {
    if (!provider.enabled) return gt`Turned off`;
    if (!provider.installed) return gt`Not installed`;
    if (provider.auth.status === "unauthenticated") return gt`Not signed in`;
    if (provider.status === "ready" && provider.availability !== "unavailable") return gt`Ready`;
    if (provider.status === "error" || provider.availability === "unavailable")
      return gt`Unavailable`;
    if (provider.status === "warning") return gt`Needs attention`;
    return gt`Installed`;
  }

  function searchRegistry() {
    const next = search.trim();
    if (next === query) registry.refresh();
    else setQuery(next);
  }

  function save(mutation: ProviderInstanceMutation) {
    return mutate({ environmentId, input: { patch: {}, providerInstanceMutation: mutation } });
  }

  async function add(driver: ProviderDriverKind, label: string, agent?: AcpRegistrySearchAgent) {
    if (
      !settings ||
      !readEnvironmentScope(environmentId, AuthProvidersManageScope) ||
      !isManagedDriverAllowed(policy, driver)
    )
      return;
    const existing = new Set([
      ...listedProviders.map((provider) => provider.instanceId),
      ...Object.keys(settings.providerInstances ?? {}),
      ...Object.keys(settings.textGenerators),
    ]);
    const rawId = deriveAvailableInstanceId(
      (name) =>
        agent
          ? deriveInstanceId(driver, name) || deriveInstanceId(driver, agent.id)
          : name === providerClients.get(driver)?.label
            ? driver
            : deriveInstanceId(driver, name) || driver,
      label,
      existing,
    );
    const instanceId = ProviderInstanceId.make(rawId);
    const iconUrl = resolveOfficialAcpRegistryIconUrl(agent?.icon);
    const result = await run<unknown>(async () => {
      if (agent) {
        const prepared = await prepare({ environmentId, input: { agentId: agent.id } });
        if (prepared._tag === "Failure") return prepared;
      }
      return save({
        operation: "create",
        instanceId,
        instance: {
          driver,
          displayName: label,
          enabled: true,
          ...(agent
            ? { config: { agentId: agent.id, ...(iconUrl ? { registryIconUrl: iconUrl } : {}) } }
            : driver === "codex"
              ? { config: { setupMode: "existing" } }
              : {}),
        },
      });
    });
    if (result) setSelection({ kind: "provider", instanceId });
  }

  function remove(instanceId: ProviderInstanceId, instance: ProviderInstanceConfig) {
    const reset = instanceId === defaultInstanceIdForDriver(instance.driver);
    const title = reset ? gt`Reset provider settings?` : gt`Remove provider?`;
    Dialog.alert(title, gt`This can stop threads that use this provider. Thread history is kept.`, [
      { text: gt`Cancel`, style: "cancel" },
      {
        text: reset ? gt`Reset` : gt`Remove`,
        style: "destructive",
        onPress: () => {
          if (!readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
          void run<unknown>(async () => {
            const removed = await save({ operation: "remove", instanceId });
            if (removed._tag === "Success") {
              setSelection(null);
              const config = instance.config as { source?: string; agentId?: string } | undefined;
              if (
                canUninstall &&
                instance.driver === ACP_REGISTRY &&
                config?.source !== "local" &&
                config?.agentId
              ) {
                const result = await uninstall({
                  environmentId,
                  input: { agentId: config.agentId },
                });
                if (result._tag === "Failure") return result;
              }
            }
            return removed;
          });
        },
      },
    ]);
  }

  return (
    <View className="gap-6">
      <SettingsSection title={environment.label}>
        {!canManage ? (
          <View className="gap-1 px-4 py-3">
            <Text textRole="body" className="font-t3-medium text-foreground">
              <T>Limited permissions</T>
            </Text>
            <Text textRole="footnote" className="text-foreground-muted">
              {gt`This session can view ${{ environment: environment.label }}'s providers but can't change their settings.`}
            </Text>
          </View>
        ) : null}
        {canAdd ? (
          <ListRow
            label={gt`Add provider`}
            icon="plus"
            onPress={() => setSelection({ kind: "add" })}
          />
        ) : null}
        {listedProviders.map((provider, index) => (
          <View
            key={provider.instanceId}
            className={
              index > 0 || canAdd || !canManage ? "border-t border-border-subtle" : undefined
            }
          >
            <ListRow
              label={providerName(provider)}
              detail={providerStatus(provider)}
              leading={
                <ProviderIcon provider={provider.driver} iconUrl={provider.iconUrl} size={22} />
              }
              onPress={() => setSelection({ kind: "provider", instanceId: provider.instanceId })}
            />
          </View>
        ))}
        {listedProviders.length === 0 ? (
          <Text textRole="body" className="px-4 py-4 text-foreground-muted">
            {gt`No providers configured.`}
          </Text>
        ) : null}
      </SettingsSection>
      {canManage && settings && policy?.limits?.providers?.allowedDrivers === undefined ? (
        <TextGeneratorSetup environment={environment} settings={settings} providers={providers} />
      ) : null}
      {selection && (selection.kind === "provider" || (canManage && settings)) ? (
        <SetupSheet
          title={
            selection.kind === "provider"
              ? selected
                ? providerName(selected)
                : gt`Provider setup`
              : selection.kind === "registry"
                ? gt`ACP Registry`
                : gt`Add provider`
          }
          onClose={() => setSelection(null)}
          dismissDisabled={pending}
          page={selectedId ?? selection.kind}
        >
          {selection.kind === "provider" ? (
            selected ? (
              <>
                <View className="flex-row items-center gap-4 px-2 py-1">
                  <View className="size-14 items-center justify-center rounded-2xl bg-grouped-card">
                    <ProviderIcon provider={selected.driver} iconUrl={selected.iconUrl} size={30} />
                  </View>
                  <View className="min-w-0 flex-1 gap-1">
                    <Text textRole="body" className="font-t3-semibold text-foreground">
                      {environment.label}
                    </Text>
                    <Text textRole="footnote" className="text-foreground-muted">
                      {providerStatus(selected)}
                    </Text>
                  </View>
                </View>
                {selected.message &&
                (selected.status === "error" || selected.status === "warning") ? (
                  <Text textRole="footnote" className="px-2 text-foreground-muted">
                    {selected.message}
                  </Text>
                ) : null}
                {canManage && settings ? (
                  <ProviderConfiguration
                    environment={environment}
                    provider={selected}
                    instance={stored ?? { driver: selected.driver, enabled: selected.enabled }}
                    account={renderAccount(selected)}
                    pending={pending}
                    onSave={async (next) =>
                      readEnvironmentScope(environmentId, AuthProvidersManageScope) &&
                      Boolean(
                        await run(() =>
                          save({
                            operation: "upsert",
                            instanceId: selected.instanceId,
                            instance: next,
                          }),
                        ),
                      )
                    }
                    onRemove={
                      stored &&
                      !isManagedSettingPath(policy, `providerInstances.${selected.instanceId}`)
                        ? () => remove(selected.instanceId, stored)
                        : undefined
                    }
                  />
                ) : (
                  <Text textRole="footnote" className="px-2 text-foreground-muted">
                    {gt`This session can view ${{ environment: environment.label }}'s providers but can't change their settings.`}
                  </Text>
                )}
              </>
            ) : pending || (selectedId && settings?.providerInstances?.[selectedId]) ? (
              <AppActivityIndicator colorClassName="accent-icon" />
            ) : (
              <Text className="text-foreground-muted">{gt`This provider is no longer available.`}</Text>
            )
          ) : selection.kind === "add" ? (
            <>
              {canBrowse ? (
                <SettingsSection>
                  <ListRow
                    label={gt`Browse ACP Registry`}
                    icon="globe"
                    disabled={pending}
                    onPress={() => {
                      setSearch("");
                      setQuery("");
                      setSelection({ kind: "registry" });
                    }}
                  />
                </SettingsSection>
              ) : null}
              <SettingsSection title={gt`Agent providers`}>
                {drivers.map((driver, index) => (
                  <View
                    key={driver.driverKind}
                    className={index > 0 ? "border-t border-border-subtle" : undefined}
                  >
                    <ListRow
                      label={driver.label}
                      leading={<ProviderIcon provider={driver.driverKind} size={22} />}
                      onPress={() => {
                        setNewName(driver.label);
                        setSelection({ kind: "create", driver: driver.driverKind });
                      }}
                    />
                  </View>
                ))}
                {addClaude}
              </SettingsSection>
            </>
          ) : selection.kind === "create" ? (
            driverToAdd ? (
              <>
                <Button
                  label={gt`Choose another provider`}
                  icon="chevron.left"
                  tone="text"
                  disabled={pending}
                  onPress={() => setSelection({ kind: "add" })}
                />
                <SettingsSection title={driverToAdd.label}>
                  <View className="px-4 py-4">
                    <SetupField
                      label={gt`Display name`}
                      value={newName}
                      onChangeText={setNewName}
                      editable={!pending}
                    />
                  </View>
                </SettingsSection>
                <Button
                  label={gt`Add provider`}
                  tone="primary"
                  fullWidth
                  loading={pending}
                  disabled={!newName.trim()}
                  onPress={() => void add(driverToAdd.driverKind, newName.trim())}
                />
              </>
            ) : null
          ) : canBrowse ? (
            <>
              <Button
                label={gt`Choose another provider`}
                icon="chevron.left"
                tone="text"
                disabled={pending}
                onPress={() => setSelection({ kind: "add" })}
              />
              <SetupField
                label={gt`Search ACP Registry`}
                value={search}
                maxLength={ACP_REGISTRY_SEARCH_QUERY_MAX_LENGTH}
                onChangeText={setSearch}
                returnKeyType="search"
                onSubmitEditing={searchRegistry}
              />
              {search.trim() !== query ? (
                <Button label={gt`Search`} icon="magnifyingglass" onPress={searchRegistry} />
              ) : null}
              {registry.isPending ? <AppActivityIndicator colorClassName="accent-icon" /> : null}
              {registry.error ? (
                <Text className="text-danger-foreground">{registry.error}</Text>
              ) : null}
              {registryAgents?.length === 0 ? (
                <Text className="text-foreground-muted">{gt`No agents found.`}</Text>
              ) : null}
              {registryAgents?.length ? (
                <SettingsSection>
                  {registryAgents.map((agent) => (
                    <ListActionRow
                      key={agent.id}
                      label={agent.name}
                      description={agent.description || agent.id}
                      icon="plus"
                      disabled={pending}
                      onPress={() => {
                        Dialog.alert(
                          gt`Install ${{ provider: agent.name }}?`,
                          gt`This downloads and runs the agent on ${{ environment: environment.label }}.`,
                          [
                            { text: gt`Cancel`, style: "cancel" },
                            {
                              text: gt`Install`,
                              onPress: () => void add(ACP_REGISTRY, agent.name, agent),
                            },
                          ],
                        );
                      }}
                    />
                  ))}
                </SettingsSection>
              ) : null}
            </>
          ) : null}
        </SetupSheet>
      ) : null}
    </View>
  );
}

function ProviderConfiguration({
  environment,
  provider,
  instance,
  account,
  pending,
  onSave,
  onRemove,
}: {
  readonly environment: SettingsTarget;
  readonly provider: ServerProvider;
  readonly instance: ProviderInstanceConfig;
  readonly account: ReactNode;
  readonly pending: boolean;
  readonly onSave: (instance: ProviderInstanceConfig) => Promise<boolean>;
  readonly onRemove: (() => void) | undefined;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [name, setName] = useState<string | null>(null);
  const [modelId, setModelId] = useState("");
  const [modelName, setModelName] = useState("");
  const [modelEditor, setModelEditor] = useState<{ slug: string | null } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const editingModel = modelEditor?.slug;
  function closeModelEditor() {
    setModelEditor(null);
    setModelId("");
    setModelName("");
  }
  const definition = providerClients.get(provider.driver);
  const stored = instance.config;
  const config = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const models = readCustomModelEntries(config.customModels);
  const schema = definition?.settingsSchema;
  const order =
    Schema.resolveAnnotations(schema ?? Schema.Unknown)?.providerSettingsFormSchema?.order ?? [];
  const position = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const fields = Object.entries(schema?.fields ?? {}).sort(
    ([left], [right]) => position(left) - position(right),
  );
  const locked =
    environment.serverConfig.managedPolicy?.limits?.providers?.lockedInstanceFields?.[
      provider.driver
    ];
  const nextModel = modelId.trim();
  const canSaveModel =
    nextModel.length > 0 &&
    (!!editingModel ||
      (!models.some((model) => model.slug === nextModel) &&
        !provider.models.some((model) => model.slug === nextModel)));

  const saveModels = (next: typeof models) =>
    onSave({ ...instance, config: { ...config, customModels: next.map(toCustomModelSetting) } });

  function renderField([key, field]: (typeof fields)[number]) {
    const annotations = Schema.resolveAnnotationsKey(field) ?? Schema.resolveAnnotations(field);
    const codexSetup = key === "setupMode" && provider.driver === "codex";
    const form: ProviderSettingsFormAnnotation = codexSetup
      ? {
          options: [
            { value: "existing", label: gt`Use existing CLI` },
            { value: "managed", label: gt`Managed runtime` },
          ],
        }
      : (annotations?.providerSettingsForm ?? {});
    const controller = form?.visibleWhen;
    const controllerField = controller && definition?.settingsSchema.fields[controller.field];
    const defaultOption =
      controllerField &&
      Schema.resolveAnnotationsKey(controllerField)?.providerSettingsForm?.options?.[0]?.value;
    const current =
      controller && (draft[controller.field] ?? config[controller.field] ?? defaultOption);
    if (
      form.hidden ||
      (!codexSetup && typeof annotations?.title !== "string") ||
      (controller && !controller.values.some((value) => value === current))
    )
      return null;
    const label = codexSetup
      ? gt`Setup mode`
      : typeof annotations?.title === "string"
        ? annotations.title
        : key;
    const value = draft[key] ?? config[key];
    const editable = !pending && !locked?.includes(`config.${key}`);
    if (form.control === "switch") {
      const initial = Schema.decodeOption(field as Schema.Decoder<unknown>)(undefined);
      return (
        <SettingsSwitchRow
          key={key}
          label={label}
          value={value === undefined ? Option.getOrUndefined(initial) === true : value === true}
          disabled={!editable}
          onValueChange={(next) => setDraft({ ...draft, [key]: next })}
        />
      );
    }
    if (form.options) {
      return (
        <SetupChoice
          key={key}
          label={label}
          value={typeof value === "string" ? value : (form.options[0]?.value ?? "")}
          options={form.options}
          disabled={!editable}
          onChange={(next) => setDraft({ ...draft, [key]: next })}
        />
      );
    }
    const secret = isSecretSetting(field);
    return (
      <SetupField
        key={key}
        label={label}
        placeholder={secret && config[key] ? gt`Credential saved` : form.placeholder}
        secureTextEntry={secret}
        value={
          typeof draft[key] === "string"
            ? draft[key]
            : !secret && typeof value === "string"
              ? value
              : ""
        }
        editable={editable}
        onChangeText={(next) => setDraft({ ...draft, [key]: next })}
      />
    );
  }

  const setupFields: typeof fields = [];
  const advancedFields: typeof fields = [];
  for (const [key, field] of fields) {
    const annotations = Schema.resolveAnnotationsKey(field) ?? Schema.resolveAnnotations(field);
    const form = annotations?.providerSettingsForm;
    if (
      (provider.driver === "codex" && key === "setupMode") ||
      (provider.driver === "antigravity" &&
        (key === "authMethod" || form?.visibleWhen?.field === "authMethod"))
    ) {
      setupFields.push([key, field]);
    } else if (typeof annotations?.title === "string" && !form?.hidden) {
      advancedFields.push([key, field]);
    }
  }

  return (
    <>
      {account ? <SettingsSection title={gt`Account`}>{account}</SettingsSection> : null}
      {!provider.installed ? (
        <ProviderInstallation environment={environment} provider={provider} />
      ) : null}
      <SettingsSection title={gt`Configuration`}>
        <SettingsSwitchRow
          label={gt`Enabled`}
          value={resolveProviderInstanceEnabled(instance)}
          disabled={pending || locked?.includes("enabled")}
          onValueChange={(enabled) => void onSave({ ...instance, enabled })}
        />
        <View className="gap-3 px-4 py-3">
          <SetupField
            label={gt`Display name`}
            value={name ?? instance.displayName ?? ""}
            editable={!pending && !locked?.includes("displayName")}
            onChangeText={setName}
          />

          {setupFields.map(renderField)}
        </View>
        {advancedFields.length > 0 ? (
          <View className="border-t border-border-subtle">
            <ListActionRow
              label={showAdvanced ? gt`Hide advanced settings` : gt`Show advanced settings`}
              icon={showAdvanced ? "chevron.up" : "chevron.down"}
              onPress={() => setShowAdvanced(!showAdvanced)}
            />
            {showAdvanced ? (
              <View className="gap-3 px-4 pt-1 pb-4">{advancedFields.map(renderField)}</View>
            ) : null}
          </View>
        ) : null}
        {name !== null || Object.keys(draft).length > 0 ? (
          <View className="px-4 pb-4">
            <Button
              label={gt`Save changes`}
              tone="primary"
              fullWidth
              loading={pending}
              onPress={() => {
                const next = { ...config };
                for (const [key, value] of Object.entries(draft)) {
                  const field = definition?.settingsSchema.fields[key];
                  const empty = typeof value === "string" && !value.trim();
                  if (locked?.includes(`config.${key}`)) continue;
                  if (empty && field && isSecretSetting(field)) continue;
                  if (
                    empty &&
                    field &&
                    Schema.resolveAnnotationsKey(field)?.providerSettingsForm?.clearWhenEmpty !==
                      "persist"
                  )
                    delete next[key];
                  else {
                    const normalized = typeof value === "string" ? value.trim() : value;
                    if (
                      field &&
                      Option.isNone(
                        Schema.decodeOption(field as Schema.Decoder<unknown>)(normalized),
                      )
                    ) {
                      const label = Schema.resolveAnnotationsKey(field)?.title;
                      Dialog.alert(
                        gt`Invalid provider setting`,
                        typeof label === "string" ? label : key,
                      );
                      return;
                    }
                    next[key] = normalized;
                  }
                }
                const { displayName, ...rest } = instance;
                const nextName = name === null ? displayName : name.trim();
                void onSave({
                  ...rest,
                  ...(Object.keys(draft).length > 0 ? { config: next } : {}),
                  ...(nextName ? { displayName: nextName } : {}),
                }).then((saved) => {
                  if (saved) {
                    setDraft({});
                    setName(null);
                  }
                });
              }}
            />
          </View>
        ) : null}
      </SettingsSection>
      {provider.installed ? (
        <ProviderInstallation environment={environment} provider={provider} />
      ) : null}
      {provider.driver !== "antigravity" &&
      definition?.settingsSchema.fields.customModels &&
      !locked?.includes("config.customModels") ? (
        <SettingsSection title={gt`Custom models`}>
          {models.map((model) => (
            <ListActionRow
              key={model.slug}
              label={model.name}
              description={model.slug}
              icon="pencil"
              disabled={pending}
              onPress={() => {
                setModelEditor({ slug: model.slug });
                setModelId(model.slug);
                setModelName(model.name);
              }}
            />
          ))}
          {modelEditor ? (
            <View className="gap-3 px-4 pt-3">
              <SetupField
                label={gt`Custom model ID`}
                value={modelId}
                onChangeText={setModelId}
                editable={!pending && !editingModel}
              />
              <SetupField
                label={gt`Model name`}
                value={modelName}
                onChangeText={setModelName}
                editable={!pending}
              />
            </View>
          ) : null}
          {editingModel ? (
            <ListActionRow
              label={gt`Remove custom model`}
              icon="trash"
              tone="danger"
              disabled={pending}
              onPress={() => {
                void saveModels(models.filter((entry) => entry.slug !== editingModel)).then(
                  (saved) => {
                    if (saved) {
                      closeModelEditor();
                    }
                  },
                );
              }}
            />
          ) : null}
          <ListActionRow
            label={
              modelEditor
                ? editingModel
                  ? gt`Save custom model`
                  : gt`Add model`
                : gt`Add custom model`
            }
            icon={modelEditor ? "checkmark" : "plus"}
            disabled={pending || (modelEditor !== null && !canSaveModel)}
            onPress={() => {
              if (!modelEditor) {
                setModelEditor({ slug: null });
                return;
              }
              const name = modelName.trim() || nextModel;
              const next = editingModel
                ? models.map((model) => (model.slug === editingModel ? { ...model, name } : model))
                : [...models, { slug: nextModel, name, capabilities: null }];
              void saveModels(next).then((saved) => {
                if (saved) {
                  closeModelEditor();
                }
              });
            }}
          />
          {modelEditor ? (
            <ListActionRow
              label={gt`Cancel`}
              icon="xmark"
              disabled={pending}
              onPress={closeModelEditor}
            />
          ) : null}
        </SettingsSection>
      ) : null}
      {onRemove ? (
        <SettingsSection>
          <ListActionRow
            label={
              provider.instanceId === defaultInstanceIdForDriver(provider.driver)
                ? gt`Reset provider settings`
                : gt`Remove provider`
            }
            icon="trash"
            tone="danger"
            disabled={pending}
            onPress={onRemove}
          />
        </SettingsSection>
      ) : null}
    </>
  );
}

function ProviderInstallation({
  environment,
  provider,
}: {
  readonly environment: SettingsTarget;
  readonly provider: ServerProvider;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  const target = { environmentId, input: { instanceId: provider.instanceId } };
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const canInstall = useAtomValue(
    serverEnvironment.startProviderInstall.permissionAtom(environmentId),
  );
  const canCancel = useAtomValue(
    serverEnvironment.cancelProviderInstall.permissionAtom(environmentId),
  );
  const canRemove = useAtomValue(
    serverEnvironment.removeProviderInstallation.permissionAtom(environmentId),
  );
  const start = useAtomCommand(serverEnvironment.startProviderInstall, { reportFailure: false });
  const cancel = useAtomCommand(serverEnvironment.cancelProviderInstall, { reportFailure: false });
  const remove = useAtomCommand(serverEnvironment.removeProviderInstallation, {
    reportFailure: false,
  });
  const install = useEnvironmentQuery(
    provider.setup?.canInstall && canRead ? serverEnvironment.providerInstallState(target) : null,
  );
  const auth = useEnvironmentQuery(
    provider.setup?.canInstall && canRead ? serverEnvironment.providerAuthState(target) : null,
  );
  const { pending, run } = useSetupAction();
  const state = install.data;
  const active =
    state?.phase === "downloading" || state?.phase === "extracting" || state?.phase === "verifying";
  const authenticating =
    auth.data?.phase === "starting" ||
    auth.data?.phase === "waiting" ||
    auth.data?.phase === "verifying";
  const operationId = state?.operationId;
  const statusError = install.error ?? auth.error;
  if (!provider.setup?.canInstall) {
    return !provider.installed && provider.driver !== ACP_REGISTRY ? (
      <SettingsSection title={gt`Installation`}>
        <Text textRole="footnote" className="px-4 py-3 text-foreground-muted">
          {gt`Automatic installation is unavailable on this environment.`}
        </Text>
      </SettingsSection>
    ) : null;
  }
  if (!canRead) return null;

  return (
    <SettingsSection title={gt`Installation`}>
      {state?.message || statusError ? (
        <Text textRole="footnote" className="px-4 py-3 text-foreground-muted">
          {statusError ?? state?.message}
        </Text>
      ) : null}
      {statusError ? (
        <ListActionRow
          label={gt`Retry`}
          icon="arrow.clockwise"
          onPress={() => {
            install.refresh();
            auth.refresh();
          }}
        />
      ) : null}
      {active && operationId && canCancel ? (
        <ListActionRow
          label={gt`Cancel installation`}
          icon="xmark"
          loading={pending}
          onPress={() =>
            void run(() => cancel({ ...target, input: { ...target.input, operationId } }))
          }
        />
      ) : !active && canInstall && !statusError ? (
        <ListActionRow
          label={state?.installedVersion ? gt`Reinstall provider` : gt`Install provider`}
          icon="arrow.down.circle"
          disabled={!state || authenticating}
          loading={pending}
          onPress={() => void run(() => start(target))}
        />
      ) : null}
      {canRemove && state?.canRemove && !active && !statusError ? (
        <ListActionRow
          label={gt`Remove managed installation`}
          icon="trash"
          tone="danger"
          disabled={pending || authenticating}
          onPress={() => {
            Dialog.alert(
              gt`Remove managed installation?`,
              gt`This removes the executable from this environment.`,
              [
                { text: gt`Cancel`, style: "cancel" },
                {
                  text: gt`Remove`,
                  style: "destructive",
                  onPress: () => void run(() => remove(target)),
                },
              ],
            );
          }}
        />
      ) : null}
    </SettingsSection>
  );
}
