import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { providerClients } from "@t3tools/client-runtime/provider-clients";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import {
  ACP_REGISTRY_SEARCH_QUERY_MAX_LENGTH,
  AuthOrchestrationReadScope,
  AuthProvidersManageScope,
  defaultInstanceIdForDriver,
  isManagedDriverAllowed,
  isManagedSettingPath,
  resolveProviderInstanceEnabled,
  type AcpRegistrySearchAgent,
  type EnvironmentId,
  type ProviderDriverKind,
  type ProviderInstanceConfig,
  type ProviderInstanceMutation,
  type ServerProvider,
} from "@t3tools/contracts";
import { type CustomModelDefinition, readCustomModelEntries } from "@t3tools/shared/model";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg } from "gt-i18n";
import { useRef, useState, type ReactNode } from "react";
import { useNavigation, useRoute } from "nitro-ui-navigation";
import type { StackNavigationProp } from "nitro-ui-navigation";
import { Text, TextInput, View } from "nitro-ui-renderer";

import { type MessageResolver, useMessages } from "../../i18n/messages.ts";
import type { SettingsRoutes } from "../../routes.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { formatQueryError } from "../../state/forge.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import {
  readEnvironmentScope,
  serverEnvironment,
  useEnvironmentScope,
} from "../../state/server.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { alert, chooseOption, confirmAlert, promptSecret } from "../../ui/uikit.ts";
import { ProviderIcon } from "../modelPicker/ProviderIcon.tsx";
import { AddClaudeAccount, ClaudeAccount } from "./ClaudeAccounts.tsx";
import { CLAUDE_DRIVER } from "./claudeAccounts.ts";
import { ActionRow, Note, SettingsPage, TextBlock, ToggleRow } from "./controls.tsx";
import { type SettingsTarget, settingsTargetsAtom } from "./EnvironmentPicker.tsx";
import { canManageProvider, ProviderAccount } from "./ProviderAccount.tsx";
import {
  ACP_REGISTRY,
  canSaveCustomModel,
  installableRegistryAgents,
  listedProviders,
  managedRegistryAgentId,
  planNewProvider,
  planProviderConfigSave,
  providerSettingsFields,
  providerStatusKind,
  settingsFieldView,
  switchValue,
  upsertCustomModel,
  withCustomModels,
  type ProviderStatusKind,
  type SettingsField,
} from "./providerSetup.logic.ts";

type Navigation = StackNavigationProp<SettingsRoutes>;

const NO_RESULT_ATOM = Atom.make(AsyncResult.initial<never, never>()).pipe(
  Atom.withLabel("nitro:provider-setup:none"),
);

export function providerStatusLabel(kind: ProviderStatusKind, m: MessageResolver): string {
  switch (kind) {
    case "off":
      return m(msg("Turned off"));
    case "notInstalled":
      return m(msg("Not installed"));
    case "notSignedIn":
      return m(msg("Not signed in"));
    case "ready":
      return m(msg("Ready"));
    case "unavailable":
      return m(msg("Unavailable"));
    case "attention":
      return m(msg("Needs attention"));
    case "installed":
      return m(msg("Installed"));
  }
}

export function providerName(provider: ServerProvider): string {
  return provider.displayName ?? providerClients.get(provider.driver)?.label ?? provider.driver;
}

/** Built-in drivers the managed policy lets this environment add. */
export function addableDrivers(target: SettingsTarget) {
  return providerClients.definitions.filter(
    (driver) =>
      driver.driverKind !== ACP_REGISTRY &&
      isManagedDriverAllowed(target.serverConfig.managedPolicy, driver.driverKind),
  );
}

/** Whether this session may search the ACP Registry and prepare an agent from it. */
export function useCanBrowseRegistry(target: SettingsTarget): boolean {
  const { environmentId } = target;
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const canPrepare = useAtomValue(
    serverEnvironment.prepareAcpRegistryAgent.permissionAtom(environmentId),
  );
  return (
    canManage &&
    canRead &&
    canPrepare &&
    isManagedDriverAllowed(target.serverConfig.managedPolicy, ACP_REGISTRY)
  );
}

/** apps/mobile's useSetupAction: one command at a time; failures other than interrupts alert. */
export function useSetupAction() {
  const m = useMessages();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  async function run<A>(action: () => Promise<AtomCommandResult<A, unknown>>): Promise<A | null> {
    if (busy.current) return null;
    busy.current = true;
    setPending(true);
    const result = await action().finally(() => {
      busy.current = false;
      setPending(false);
    });
    if (result._tag === "Success") return result.value;
    if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      alert(
        m(msg("Could not complete setup")),
        error instanceof Error ? (errorDisplayMessage(error, m) ?? error.message) : String(error),
      );
    }
    return null;
  }
  return { pending, run };
}

export function useTarget(environmentId: EnvironmentId): SettingsTarget | undefined {
  return useAtomValue(settingsTargetsAtom).find((target) => target.environmentId === environmentId);
}

function useProviders(environmentId: EnvironmentId): ReadonlyArray<ServerProvider> {
  return useAtomValue(environmentPresentations.providersByEnvironmentAtom).get(environmentId) ?? [];
}

function mutateInstance(environmentId: EnvironmentId, mutation: ProviderInstanceMutation) {
  return runAtomCommand(
    appAtomRegistry,
    serverEnvironment.mutateProviderInstance,
    { environmentId, input: { patch: {}, providerInstanceMutation: mutation } },
    { reportFailure: false, reportDefect: false },
  );
}

/** A provider row: its icon, name and a status on the trailing side. */
export function ProviderRow(props: {
  readonly driver: string;
  readonly iconUrl?: string | null | undefined;
  readonly title: string;
  readonly detail?: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const disabled = props.disabled === true;
  const content = (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        paddingLeft: 18,
        paddingRight: 18,
        paddingTop: 10,
        paddingBottom: 10,
      }}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <ProviderIcon driver={props.driver} iconUrl={props.iconUrl} size={22} />
      <Text
        fontSize={17}
        color={theme.foreground}
        numberOfLines={1}
        iosRenderer="core-text"
        layout={{ flex: 1 }}
      >
        {props.title}
      </Text>
      {props.detail === undefined ? null : (
        <Text fontSize={15} color={theme.muted} numberOfLines={1}>
          {props.detail}
        </Text>
      )}
      <Icon name="chevron.right" size={16} color={theme.chevron} />
    </View>
  );
  return disabled ? content : <Pressable onPress={props.onPress}>{content}</Pressable>;
}

/** apps/mobile's SetupField: a caption over an input; uncontrolled, so a new key resets it. */
export function SetupField(props: {
  readonly label: string;
  readonly defaultValue: string;
  readonly placeholder?: string | undefined;
  readonly editable: boolean;
  readonly maxLength?: number;
  readonly onChange: (value: string) => void;
}) {
  const theme = useTheme();
  const { maxLength } = props;
  return (
    <View layout={{ gap: 6, paddingLeft: 18, paddingRight: 18, paddingTop: 12, paddingBottom: 12 }}>
      <Text fontSize={14} color={theme.secondary}>
        {props.label}
      </Text>
      <TextInput
        defaultValue={props.defaultValue}
        placeholder={props.placeholder ?? ""}
        onTextChanged={(change) => props.onChange(change.text)}
        onBeforeTextChange={(edit) =>
          !props.editable || (maxLength !== undefined && edit.proposedText.length > maxLength)
            ? edit.text
            : edit.proposedText
        }
        layout={{ minHeight: 32 }}
        style={{ opacity: props.editable ? 1 : 0.5 }}
      />
    </View>
  );
}

/**
 * A credential row. Nitro's text input cannot mask, so the value is entered in the native
 * secure prompt and the row shows only whether one is saved or entered.
 */
export function SecretRow(props: {
  readonly label: string;
  readonly saved: boolean;
  readonly entered: boolean;
  readonly placeholder?: string | undefined;
  readonly disabled: boolean;
  readonly onEnter: (value: string) => void;
}) {
  const m = useMessages();
  return (
    <GroupedRow
      icon="key"
      title={props.label}
      detail={
        props.entered
          ? "••••••••"
          : props.saved
            ? m(msg("Credential saved"))
            : (props.placeholder ?? undefined)
      }
      chevron
      disabled={props.disabled}
      onPress={() =>
        void promptSecret({
          title: props.label,
          placeholder: props.label,
          confirmText: m(msg("Continue")),
        }).then((value) => {
          if (value !== undefined) props.onEnter(value);
        })
      }
    />
  );
}

/** apps/mobile's SetupChoice: a value row that opens the native option sheet. */
export function ChoiceValueRow(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const theme = useTheme();
  const selected = props.options.find((option) => option.value === props.value);
  const content = (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        paddingLeft: 18,
        paddingRight: 18,
      }}
      style={{ opacity: props.disabled ? 0.5 : 1 }}
    >
      <Text fontSize={17} color={theme.foreground}>
        {props.label}
      </Text>
      <Text
        fontSize={15}
        color={theme.secondary}
        numberOfLines={1}
        iosRenderer="label"
        textAlign="end"
        layout={{ flex: 1 }}
      >
        {selected?.label ?? props.value}
      </Text>
      <Icon name="chevron.up.chevron.down" size={14} color={theme.tertiary} />
    </View>
  );
  if (props.disabled) return content;
  return (
    <Pressable
      onPress={() =>
        void chooseOption(
          props.label,
          props.options.map((option) => ({
            title: option.label,
            selected: option.value === props.value,
          })),
        ).then((index) => {
          const option = props.options[index];
          if (option !== undefined) props.onChange(option.value);
        })
      }
    >
      {content}
    </Pressable>
  );
}

function ButtonRow(props: { readonly children: ReactNode }) {
  return (
    <View layout={{ paddingLeft: 18, paddingRight: 18, paddingTop: 6, paddingBottom: 14 }}>
      {props.children}
    </View>
  );
}

export function ProviderScreen() {
  const m = useMessages();
  const theme = useTheme();
  const navigation = useNavigation<Navigation>();
  const { environmentId, instanceId } = useRoute().params as SettingsRoutes["Provider"];
  const target = useTarget(environmentId);
  const providers = useProviders(environmentId);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const canUninstall = useAtomValue(
    serverEnvironment.uninstallAcpRegistryManagedBinary.permissionAtom(environmentId),
  );
  const { pending, run } = useSetupAction();
  // A reset drops the stored instance; remounting the form clears its uncontrolled fields.
  const [revision, setRevision] = useState(0);
  if (target === undefined) {
    return (
      <SettingsPage lazy>
        <Note>{m(msg("Select a connected environment."))}</Note>
      </SettingsPage>
    );
  }
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  const stored = settings?.providerInstances?.[instanceId];
  if (provider === undefined) {
    return (
      <SettingsPage lazy>
        {pending || stored !== undefined ? (
          <ActivityIndicator />
        ) : (
          <Note>{m(msg("This provider is no longer available."))}</Note>
        )}
      </SettingsPage>
    );
  }
  const policy = target.serverConfig.managedPolicy;
  const status = providerStatusLabel(providerStatusKind(provider), m);
  const account = canManageProvider(provider) ? (
    <ProviderAccount
      environmentId={environmentId}
      environmentLabel={target.label}
      provider={provider}
    />
  ) : provider.driver === CLAUDE_DRIVER ? (
    <ClaudeAccount environment={target} provider={provider} />
  ) : null;

  const remove = async (instance: ProviderInstanceConfig) => {
    const reset = instanceId === defaultInstanceIdForDriver(instance.driver);
    const confirmed = await confirmAlert({
      title: reset ? m(msg("Reset provider settings?")) : m(msg("Remove provider?")),
      message: m(msg("This can stop threads that use this provider. Thread history is kept.")),
      confirmTitle: reset ? m(msg("Reset")) : m(msg("Remove")),
      destructive: true,
    });
    if (!confirmed || !readEnvironmentScope(environmentId, AuthProvidersManageScope)) return;
    const agentId = canUninstall ? managedRegistryAgentId(instance) : undefined;
    const removed = await run(() =>
      mutateInstance(environmentId, { operation: "remove", instanceId }),
    );
    if (removed === null) return;
    if (reset) setRevision((value) => value + 1);
    else navigation.goBack();
    // The instance is gone either way; a failed uninstall only leaves its binary behind.
    if (agentId !== undefined) {
      await run(() =>
        runAtomCommand(
          appAtomRegistry,
          serverEnvironment.uninstallAcpRegistryManagedBinary,
          { environmentId, input: { agentId } },
          { reportFailure: false, reportDefect: false },
        ),
      );
    }
  };

  return (
    <SettingsPage lazy>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 16, paddingLeft: 4 }}>
        <View
          layout={{ width: 56, height: 56, alignItems: "center", justifyContent: "center" }}
          style={{ background: theme.groupedCard, cornerRadius: 16 }}
        >
          <ProviderIcon driver={provider.driver} iconUrl={provider.iconUrl} size={30} />
        </View>
        <View layout={{ flex: 1, gap: 4 }}>
          <Text fontSize={20} fontWeight="semibold" color={theme.foreground} numberOfLines={2}>
            {providerName(provider)}
          </Text>
          <Text fontSize={14} color={theme.secondary} numberOfLines={1}>
            {`${target.label} · ${status}`}
          </Text>
        </View>
      </View>
      {provider.message && (provider.status === "error" || provider.status === "warning") ? (
        <Note>{provider.message}</Note>
      ) : null}
      {canManage && settings ? (
        <ProviderConfiguration
          key={`${instanceId}:${revision}`}
          target={target}
          provider={provider}
          instance={stored ?? { driver: provider.driver, enabled: provider.enabled }}
          account={account}
          pending={pending}
          onSave={async (next) =>
            readEnvironmentScope(environmentId, AuthProvidersManageScope) &&
            (await run(() =>
              mutateInstance(environmentId, { operation: "upsert", instanceId, instance: next }),
            )) !== null
          }
          onRemove={
            stored && !isManagedSettingPath(policy, `providerInstances.${instanceId}`)
              ? () => void remove(stored)
              : undefined
          }
        />
      ) : (
        <Note>
          {m(
            msg`This session can view ${{ environment: target.label }}'s providers but can't change their settings.`,
          )}
        </Note>
      )}
    </SettingsPage>
  );
}

function ProviderConfiguration(props: {
  readonly target: SettingsTarget;
  readonly provider: ServerProvider;
  readonly instance: ProviderInstanceConfig;
  readonly account: ReactNode;
  readonly pending: boolean;
  readonly onSave: (instance: ProviderInstanceConfig) => Promise<boolean>;
  readonly onRemove: (() => void) | undefined;
}) {
  const { target, provider, instance, pending, onSave } = props;
  const m = useMessages();
  const theme = useTheme();
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [name, setName] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const config =
    instance.config && typeof instance.config === "object"
      ? (instance.config as Record<string, unknown>)
      : {};
  const values = { ...config, ...draft };
  const { setup, advanced } = providerSettingsFields(provider.driver);
  const locked =
    target.serverConfig.managedPolicy?.limits?.providers?.lockedInstanceFields?.[provider.driver];
  const codexSetup = {
    label: m(msg("Setup mode")),
    existing: m(msg("Use existing CLI")),
    managed: m(msg("Managed runtime")),
  };
  const definition = providerClients.get(provider.driver);
  const dirty = name !== null || Object.keys(draft).length > 0;

  function renderField(field: SettingsField) {
    const view = settingsFieldView({ driver: provider.driver, field, values, codexSetup });
    if (view === null) return null;
    const { key } = view;
    const editable = !pending && !locked?.includes(`config.${key}`);
    const setValue = (value: string | boolean) => setDraft({ ...draft, [key]: value });
    switch (view.control) {
      case "switch":
        return (
          <ToggleRow
            key={key}
            title={view.label}
            value={switchValue(field[1], values[key])}
            disabled={!editable}
            onChange={setValue}
          />
        );
      case "select": {
        const value = values[key];
        return (
          <ChoiceValueRow
            key={key}
            label={view.label}
            value={typeof value === "string" ? value : (view.options[0]?.value ?? "")}
            options={view.options}
            disabled={!editable}
            onChange={setValue}
          />
        );
      }
      case "text":
        return view.secret ? (
          <SecretRow
            key={key}
            label={view.label}
            saved={Boolean(config[key])}
            entered={typeof draft[key] === "string" && draft[key] !== ""}
            placeholder={view.placeholder}
            disabled={!editable}
            onEnter={setValue}
          />
        ) : (
          <SetupField
            key={key}
            label={view.label}
            defaultValue={typeof values[key] === "string" ? values[key] : ""}
            placeholder={view.placeholder}
            editable={editable}
            onChange={setValue}
          />
        );
    }
  }

  const save = () => {
    const plan = planProviderConfigSave({ instance, draft, name, locked });
    if ("invalidField" in plan) {
      alert(m(msg("Invalid provider setting")), plan.invalidField);
      return;
    }
    void onSave(plan.instance).then((saved) => {
      if (saved) {
        setDraft({});
        setName(null);
      }
    });
  };

  return (
    <>
      {props.account ? (
        <GroupedSection title={m(msg("Account"))}>{props.account}</GroupedSection>
      ) : null}
      {provider.installed ? null : <ProviderInstallation target={target} provider={provider} />}
      <GroupedSection title={m(msg("Configuration"))}>
        <ToggleRow
          title={m(msg("Enabled"))}
          value={resolveProviderInstanceEnabled(instance)}
          disabled={pending || locked?.includes("enabled") === true}
          onChange={(enabled) => void onSave({ ...instance, enabled })}
        />
        <SetupField
          label={m(msg("Display name"))}
          defaultValue={instance.displayName ?? ""}
          editable={!pending && !locked?.includes("displayName")}
          onChange={setName}
        />
        {setup.map(renderField)}
        {advanced.length > 0 ? (
          <ActionRow
            icon={showAdvanced ? "chevron.up" : "chevron.down"}
            title={
              showAdvanced ? m(msg("Hide advanced settings")) : m(msg("Show advanced settings"))
            }
            onPress={() => setShowAdvanced(!showAdvanced)}
          />
        ) : null}
        {showAdvanced ? advanced.map(renderField) : null}
        {dirty ? (
          <ButtonRow>
            <Button
              label={m(msg("Save changes"))}
              tone="primary"
              fullWidth
              disabled={pending}
              onPress={save}
            />
          </ButtonRow>
        ) : null}
      </GroupedSection>
      {provider.installed ? <ProviderInstallation target={target} provider={provider} /> : null}
      {provider.driver !== "antigravity" &&
      definition?.settingsSchema.fields.customModels &&
      !locked?.includes("config.customModels") ? (
        <CustomModels
          provider={provider}
          models={readCustomModelEntries(config.customModels)}
          pending={pending}
          onSave={(models) => onSave(withCustomModels(instance, models))}
        />
      ) : null}
      {props.onRemove ? (
        <GroupedSection>
          <GroupedRow
            icon="trash"
            title={
              provider.instanceId === defaultInstanceIdForDriver(provider.driver)
                ? m(msg("Reset provider settings"))
                : m(msg("Remove provider"))
            }
            tint={theme.danger}
            disabled={pending}
            onPress={props.onRemove}
          />
        </GroupedSection>
      ) : null}
    </>
  );
}

function CustomModels(props: {
  readonly provider: ServerProvider;
  readonly models: ReadonlyArray<CustomModelDefinition>;
  readonly pending: boolean;
  readonly onSave: (models: ReadonlyArray<CustomModelDefinition>) => Promise<boolean>;
}) {
  const { models, pending } = props;
  const m = useMessages();
  const theme = useTheme();
  const [editor, setEditor] = useState<{ readonly slug: string | null } | null>(null);
  const [slug, setSlug] = useState("");
  const [modelName, setModelName] = useState("");
  const editing = editor?.slug ?? null;
  const close = () => {
    setEditor(null);
    setSlug("");
    setModelName("");
  };
  const open = (next: { readonly slug: string; readonly name: string } | null) => {
    setEditor({ slug: next?.slug ?? null });
    setSlug(next?.slug ?? "");
    setModelName(next?.name ?? "");
  };
  const canSave = canSaveCustomModel({
    slug,
    editing,
    custom: models,
    builtIn: props.provider.models,
  });
  const commit = (next: ReadonlyArray<CustomModelDefinition>) =>
    void props.onSave(next).then((saved) => {
      if (saved) close();
    });
  return (
    <GroupedSection title={m(msg("Custom models"))}>
      {models.map((model) => (
        <GroupedRow
          key={model.slug}
          icon="pencil"
          title={model.name}
          subtitle={model.slug}
          disabled={pending}
          onPress={() => open(model)}
        />
      ))}
      {editor === null ? (
        <ActionRow
          icon="plus"
          title={m(msg("Add custom model"))}
          disabled={pending}
          onPress={() => open(null)}
        />
      ) : (
        <View key={editing ?? "new"}>
          <SetupField
            label={m(msg("Custom model ID"))}
            defaultValue={slug}
            editable={!pending && editing === null}
            onChange={setSlug}
          />
          <SetupField
            label={m(msg("Model name"))}
            defaultValue={modelName}
            editable={!pending}
            onChange={setModelName}
          />
          <ActionRow
            icon="checkmark"
            title={editing === null ? m(msg("Add model")) : m(msg("Save custom model"))}
            disabled={pending || !canSave}
            onPress={() => commit(upsertCustomModel(models, { editing, slug, name: modelName }))}
          />
          {editing === null ? null : (
            <GroupedRow
              icon="trash"
              title={m(msg("Remove custom model"))}
              tint={theme.danger}
              disabled={pending}
              onPress={() => commit(models.filter((model) => model.slug !== editing))}
            />
          )}
          <ActionRow icon="xmark" title={m(msg("Cancel"))} disabled={pending} onPress={close} />
        </View>
      )}
    </GroupedSection>
  );
}

function ProviderInstallation(props: {
  readonly target: SettingsTarget;
  readonly provider: ServerProvider;
}) {
  const { provider } = props;
  const { environmentId } = props.target;
  const m = useMessages();
  const theme = useTheme();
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
  const watch = provider.setup?.canInstall === true && canRead;
  const installAtom = watch ? serverEnvironment.providerInstallState(target) : NO_RESULT_ATOM;
  const authAtom = watch ? serverEnvironment.providerAuthState(target) : NO_RESULT_ATOM;
  const install = useAtomValue(installAtom);
  const auth = useAtomValue(authAtom);
  const refreshInstall = useAtomRefresh(installAtom);
  const refreshAuth = useAtomRefresh(authAtom);
  const { pending, run } = useSetupAction();
  const state = AsyncResult.getOrElse(install, () => null);
  const authState = AsyncResult.getOrElse(auth, () => null);
  const active =
    state?.phase === "downloading" || state?.phase === "extracting" || state?.phase === "verifying";
  const authenticating =
    authState?.phase === "starting" ||
    authState?.phase === "waiting" ||
    authState?.phase === "verifying";
  const operationId = state?.operationId;
  // Either status failing offers Retry; a pending auth status alone never blocks it.
  const statusError =
    install._tag === "Failure"
      ? formatQueryError(install.cause, m)
      : auth._tag === "Failure"
        ? formatQueryError(auth.cause, m)
        : null;
  if (provider.setup?.canInstall !== true) {
    return !provider.installed && provider.driver !== ACP_REGISTRY ? (
      <GroupedSection title={m(msg("Installation"))}>
        <TextBlock lines={[m(msg("Automatic installation is unavailable on this environment."))]} />
      </GroupedSection>
    ) : null;
  }
  if (!canRead) return null;
  return (
    <GroupedSection title={m(msg("Installation"))}>
      {state?.message || statusError ? <TextBlock lines={[statusError ?? state?.message]} /> : null}
      {statusError ? (
        <ActionRow
          icon="arrow.clockwise"
          title={m(msg("Retry"))}
          onPress={() => {
            refreshInstall();
            refreshAuth();
          }}
        />
      ) : null}
      {active && operationId && canCancel ? (
        <ActionRow
          icon="xmark"
          title={m(msg("Cancel installation"))}
          busy={pending}
          onPress={() =>
            void run(() =>
              runAtomCommand(
                appAtomRegistry,
                serverEnvironment.cancelProviderInstall,
                { environmentId, input: { instanceId: provider.instanceId, operationId } },
                { reportFailure: false, reportDefect: false },
              ),
            )
          }
        />
      ) : !active && canInstall && !statusError ? (
        <ActionRow
          icon="arrow.down.circle"
          title={
            state?.installedVersion ? m(msg("Reinstall provider")) : m(msg("Install provider"))
          }
          busy={pending}
          disabled={state === null || authenticating}
          onPress={() =>
            void run(() =>
              runAtomCommand(appAtomRegistry, serverEnvironment.startProviderInstall, target, {
                reportFailure: false,
                reportDefect: false,
              }),
            )
          }
        />
      ) : null}
      {canRemove && state?.canRemove && !active && !statusError ? (
        <GroupedRow
          icon="trash"
          title={m(msg("Remove managed installation"))}
          tint={theme.danger}
          disabled={pending || authenticating}
          onPress={() =>
            void confirmAlert({
              title: m(msg("Remove managed installation?")),
              message: m(msg("This removes the executable from this environment.")),
              confirmTitle: m(msg("Remove")),
              destructive: true,
            }).then((confirmed) => {
              if (!confirmed) return;
              void run(() =>
                runAtomCommand(
                  appAtomRegistry,
                  serverEnvironment.removeProviderInstallation,
                  target,
                  {
                    reportFailure: false,
                    reportDefect: false,
                  },
                ),
              );
            })
          }
        />
      ) : null}
    </GroupedSection>
  );
}

/** Creates an instance, preparing a registry agent first, then opens its page. */
function useAddProvider(target: SettingsTarget) {
  const navigation = useNavigation<Navigation>();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(target.environmentId));
  const providers = useProviders(target.environmentId);
  const { pending, run } = useSetupAction();
  async function add(driver: ProviderDriverKind, label: string, agent?: AcpRegistrySearchAgent) {
    if (
      !settings ||
      !readEnvironmentScope(target.environmentId, AuthProvidersManageScope) ||
      !isManagedDriverAllowed(target.serverConfig.managedPolicy, driver)
    )
      return;
    const { instanceId, instance } = planNewProvider({
      driver,
      label,
      ...(agent ? { agent } : {}),
      existingIds: new Set([
        ...listedProviders(providers, settings).map((provider) => provider.instanceId),
        ...Object.keys(settings.providerInstances ?? {}),
        ...Object.keys(settings.textGenerators),
      ]),
    });
    const created = await run<unknown>(async () => {
      if (agent) {
        const prepared = await runAtomCommand(
          appAtomRegistry,
          serverEnvironment.prepareAcpRegistryAgent,
          { environmentId: target.environmentId, input: { agentId: agent.id } },
          { reportFailure: false, reportDefect: false },
        );
        if (prepared._tag === "Failure") return prepared;
      }
      return mutateInstance(target.environmentId, { operation: "create", instanceId, instance });
    });
    if (created !== null) {
      // Close the whole add flow so Back from the new provider returns to the list.
      const routes = navigation.getState().routes;
      const firstAdd = routes.findIndex((route) => route.name === "AddProvider");
      if (firstAdd > 0) navigation.pop(routes.length - firstAdd);
      navigation.navigate("Provider", { environmentId: target.environmentId, instanceId });
    }
  }
  return { pending, add, ready: settings !== null && settings !== undefined };
}

export function AddProviderScreen() {
  const m = useMessages();
  const navigation = useNavigation<Navigation>();
  const { environmentId } = useRoute().params as SettingsRoutes["AddProvider"];
  const target = useTarget(environmentId);
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  if (target === undefined) {
    return (
      <SettingsPage lazy>
        <Note>{m(msg("Select a connected environment."))}</Note>
      </SettingsPage>
    );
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
  return <AddProviderChooser target={target} navigation={navigation} />;
}

function AddProviderChooser(props: {
  readonly target: SettingsTarget;
  readonly navigation: Navigation;
}) {
  const { target, navigation } = props;
  const m = useMessages();
  const canBrowse = useCanBrowseRegistry(target);
  const drivers = addableDrivers(target);
  return (
    <SettingsPage lazy>
      {canBrowse ? (
        <GroupedSection>
          <GroupedRow
            icon="globe"
            title={m(msg("Browse ACP Registry"))}
            chevron
            onPress={() =>
              navigation.navigate("AcpRegistry", { environmentId: target.environmentId })
            }
          />
        </GroupedSection>
      ) : null}
      <GroupedSection title={m(msg("Agent providers"))}>
        {drivers.map((driver) => (
          <ProviderRow
            key={driver.driverKind}
            driver={driver.driverKind}
            title={driver.label}
            onPress={() =>
              navigation.navigate("NewProvider", {
                environmentId: target.environmentId,
                driver: driver.driverKind,
              })
            }
          />
        ))}
        {isManagedDriverAllowed(target.serverConfig.managedPolicy, CLAUDE_DRIVER) ? (
          <AddClaudeAccount environment={target} />
        ) : null}
      </GroupedSection>
    </SettingsPage>
  );
}

export function NewProviderScreen() {
  const m = useMessages();
  const { environmentId, driver } = useRoute().params as SettingsRoutes["NewProvider"];
  const target = useTarget(environmentId);
  const definition = providerClients.get(driver);
  if (target === undefined || definition === undefined) {
    return (
      <SettingsPage lazy>
        <Note>{m(msg("Select a connected environment."))}</Note>
      </SettingsPage>
    );
  }
  return <NewProviderForm target={target} driver={driver} label={definition.label} />;
}

function NewProviderForm(props: {
  readonly target: SettingsTarget;
  readonly driver: ProviderDriverKind;
  readonly label: string;
}) {
  const m = useMessages();
  const [name, setName] = useState(props.label);
  const { pending, add, ready } = useAddProvider(props.target);
  const canManage = useEnvironmentScope(props.target.environmentId, AuthProvidersManageScope);
  const allowed = isManagedDriverAllowed(props.target.serverConfig.managedPolicy, props.driver);
  if (!canManage || !allowed) {
    return (
      <SettingsPage lazy>
        <Note>
          {m(
            msg`This session can view ${{ environment: props.target.label }}'s providers but can't change their settings.`,
          )}
        </Note>
      </SettingsPage>
    );
  }
  return (
    <SettingsPage lazy>
      <GroupedSection title={props.label}>
        <SetupField
          label={m(msg("Display name"))}
          defaultValue={props.label}
          editable={!pending}
          onChange={setName}
        />
      </GroupedSection>
      <Button
        label={m(msg("Add provider"))}
        tone="primary"
        fullWidth
        disabled={pending || !ready || !name.trim()}
        onPress={() => void add(props.driver, name.trim())}
      />
    </SettingsPage>
  );
}

export function AcpRegistryScreen() {
  const m = useMessages();
  const { environmentId } = useRoute().params as SettingsRoutes["AcpRegistry"];
  const target = useTarget(environmentId);
  if (target === undefined) {
    return (
      <SettingsPage lazy>
        <Note>{m(msg("Select a connected environment."))}</Note>
      </SettingsPage>
    );
  }
  return <AcpRegistrySearch target={target} />;
}

function AcpRegistrySearch(props: { readonly target: SettingsTarget }) {
  const { target } = props;
  const m = useMessages();
  const canBrowse = useCanBrowseRegistry(target);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const { pending, add } = useAddProvider(target);
  const registryAtom = canBrowse
    ? serverEnvironment.searchAcpRegistry({
        environmentId: target.environmentId,
        input: { query, limit: 24 },
      })
    : NO_RESULT_ATOM;
  const registry = useAtomValue(registryAtom);
  const refresh = useAtomRefresh(registryAtom);
  const data = AsyncResult.getOrElse(registry, () => null);
  const agents = data === null ? null : installableRegistryAgents(data.agents);
  const submit = () => {
    const next = search.trim();
    if (next === query) refresh();
    else setQuery(next);
  };
  if (!canBrowse) {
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
  return (
    <SettingsPage lazy>
      <GroupedSection>
        <SetupField
          label={m(msg("Search ACP Registry"))}
          defaultValue=""
          editable
          maxLength={ACP_REGISTRY_SEARCH_QUERY_MAX_LENGTH}
          onChange={setSearch}
        />
        <ActionRow
          icon="magnifyingglass"
          title={m(msg("Search"))}
          busy={registry.waiting}
          onPress={submit}
        />
      </GroupedSection>
      {registry._tag === "Failure" ? (
        <Note tone="danger">{formatQueryError(registry.cause, m)}</Note>
      ) : null}
      {agents === null && registry.waiting ? <ActivityIndicator /> : null}
      {agents?.length === 0 ? <Note>{m(msg("No agents found."))}</Note> : null}
      {agents?.length ? (
        <GroupedSection>
          {agents.map((agent) => (
            <ProviderRow
              key={agent.id}
              driver={ACP_REGISTRY}
              iconUrl={agent.icon}
              title={agent.name}
              detail={agent.version}
              disabled={pending}
              onPress={() =>
                void confirmAlert({
                  title: m(msg`Install ${{ provider: agent.name }}?`),
                  message: [
                    agent.description,
                    m(msg`This downloads and runs the agent on ${{ environment: target.label }}.`),
                  ]
                    .filter(Boolean)
                    .join("\n\n"),
                  confirmTitle: m(msg("Install")),
                }).then((confirmed) => {
                  if (confirmed) void add(ACP_REGISTRY, agent.name, agent);
                })
              }
            />
          ))}
        </GroupedSection>
      ) : null}
    </SettingsPage>
  );
}
