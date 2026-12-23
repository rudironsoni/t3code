import {
  defaultInstanceIdForDriver,
  isSecretSetting,
  ProviderDriverKind,
  ProviderInstanceId,
  resolveOfficialAcpRegistryIconUrl,
  TextGeneratorConfig,
  type AcpRegistrySearchAgent,
  type ProviderInstanceConfig,
  type ProviderSettingsFormAnnotation,
  type ServerProvider,
  type ServerSettings,
  type TextGeneratorKind,
} from "@t3tools/contracts";
import { type CustomModelDefinition, toCustomModelSetting } from "@t3tools/shared/model";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { providerClients } from "./providerClients.ts";
import { deriveAvailableInstanceId, deriveInstanceId } from "./providerInstanceIds.ts";
import { isProviderCheckPending } from "./state/providerInstanceDisplay.ts";

export const ACP_REGISTRY = ProviderDriverKind.make("acpRegistry");

const BUILT_IN_REGISTRY_AGENTS = new Set(
  providerClients.definitions.flatMap((driver) => driver.acpRegistryAgentIds ?? []),
);

/** Registry agents T3 Code does not already ship as a first-party provider. */
export function installableRegistryAgents(
  agents: ReadonlyArray<AcpRegistrySearchAgent>,
): ReadonlyArray<AcpRegistrySearchAgent> {
  return agents.filter((agent) => !BUILT_IN_REGISTRY_AGENTS.has(agent.id));
}

/** Hides untouched, disabled default instances of drivers the user never set up. */
export function listedProviders(
  providers: ReadonlyArray<ServerProvider>,
  settings: ServerSettings | null | undefined,
): ReadonlyArray<ServerProvider> {
  return providers.filter(
    (provider) =>
      provider.instanceId !== defaultInstanceIdForDriver(provider.driver) ||
      provider.driver === "codex" ||
      provider.driver === "claudeAgent" ||
      provider.enabled ||
      !!settings?.providerInstances?.[provider.instanceId],
  );
}

export type ProviderStatusKind =
  | "off"
  | "checking"
  | "notInstalled"
  | "notSignedIn"
  | "ready"
  | "unavailable"
  | "attention"
  | "installed";

export function providerStatusKind(provider: ServerProvider): ProviderStatusKind {
  if (!provider.enabled) return "off";
  // An ACP Registry agent that is not prepared looks the same as a pending check, for good.
  if (provider.driver !== ACP_REGISTRY && isProviderCheckPending(provider)) return "checking";
  if (!provider.installed) return "notInstalled";
  if (provider.auth.status === "unauthenticated") return "notSignedIn";
  if (provider.status === "ready" && provider.availability !== "unavailable") return "ready";
  if (provider.status === "error" || provider.availability === "unavailable") return "unavailable";
  if (provider.status === "warning") return "attention";
  return "installed";
}

/** The create mutation's instance for a built-in driver or an ACP Registry agent. */
export function planNewProvider(input: {
  readonly driver: ProviderDriverKind;
  readonly label: string;
  readonly agent?: Pick<AcpRegistrySearchAgent, "id" | "icon">;
  readonly existingIds: ReadonlySet<string>;
}): { readonly instanceId: ProviderInstanceId; readonly instance: ProviderInstanceConfig } {
  const { driver, label, agent } = input;
  const instanceId = ProviderInstanceId.make(
    deriveAvailableInstanceId(
      (name) =>
        agent
          ? deriveInstanceId(driver, name) || deriveInstanceId(driver, agent.id)
          : name === providerClients.get(driver)?.label
            ? driver
            : deriveInstanceId(driver, name) || driver,
      label,
      input.existingIds,
    ),
  );
  const iconUrl = resolveOfficialAcpRegistryIconUrl(agent?.icon);
  return {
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
  };
}

/** The ACP Registry agent whose managed binary goes away with this instance, if any. */
export function managedRegistryAgentId(instance: ProviderInstanceConfig): string | undefined {
  if (instance.driver !== ACP_REGISTRY) return undefined;
  const config = instance.config as { source?: unknown; agentId?: unknown } | undefined;
  return config?.source !== "local" && typeof config?.agentId === "string"
    ? config.agentId
    : undefined;
}

export type SettingsField = readonly [key: string, field: Schema.Top];

function fieldAnnotations(field: Schema.Top) {
  return Schema.resolveAnnotationsKey(field) ?? Schema.resolveAnnotations(field);
}

/** A driver's titled settings in form order: setup choices first, the rest behind Advanced. */
export function providerSettingsFields(driver: ProviderDriverKind): {
  readonly setup: ReadonlyArray<SettingsField>;
  readonly advanced: ReadonlyArray<SettingsField>;
} {
  const schema = providerClients.get(driver)?.settingsSchema;
  const order =
    Schema.resolveAnnotations(schema ?? Schema.Unknown)?.providerSettingsFormSchema?.order ?? [];
  const position = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const fields = Object.entries(schema?.fields ?? {}).sort(
    ([left], [right]) => position(left) - position(right),
  );
  const setup: SettingsField[] = [];
  const advanced: SettingsField[] = [];
  for (const [key, field] of fields) {
    const annotations = fieldAnnotations(field);
    const form = annotations?.providerSettingsForm;
    if (
      (driver === "codex" && key === "setupMode") ||
      (driver === "antigravity" &&
        (key === "authMethod" || form?.visibleWhen?.field === "authMethod"))
    ) {
      setup.push([key, field]);
    } else if (typeof annotations?.title === "string" && !form?.hidden) {
      advanced.push([key, field]);
    }
  }
  return { setup, advanced };
}

export type SettingsFieldView =
  | { readonly control: "switch"; readonly key: string; readonly label: string }
  | {
      readonly control: "select";
      readonly key: string;
      readonly label: string;
      readonly options: NonNullable<ProviderSettingsFormAnnotation["options"]>;
    }
  | {
      readonly control: "text";
      readonly key: string;
      readonly label: string;
      readonly secret: boolean;
      readonly placeholder: string | undefined;
    };

/**
 * How a field shows, or null while hidden. Codex's setup mode is hidden in the schema, which
 * desktop also overrides with its own two choices; the caller passes their translated labels.
 */
export function settingsFieldView(input: {
  readonly driver: ProviderDriverKind;
  readonly field: SettingsField;
  readonly values: Readonly<Record<string, unknown>>;
  readonly codexSetup: {
    readonly label: string;
    readonly existing: string;
    readonly managed: string;
  };
}): SettingsFieldView | null {
  const [key, field] = input.field;
  const annotations = fieldAnnotations(field);
  const codexSetup = key === "setupMode" && input.driver === "codex";
  const form: ProviderSettingsFormAnnotation = codexSetup
    ? {
        options: [
          { value: "existing", label: input.codexSetup.existing },
          { value: "managed", label: input.codexSetup.managed },
        ],
      }
    : (annotations?.providerSettingsForm ?? {});
  const controller = form.visibleWhen;
  const controllerField =
    controller && providerClients.get(input.driver)?.settingsSchema.fields[controller.field];
  const defaultOption =
    controllerField && fieldAnnotations(controllerField)?.providerSettingsForm?.options?.[0]?.value;
  const current = controller && (input.values[controller.field] ?? defaultOption);
  if (
    form.hidden ||
    (!codexSetup && typeof annotations?.title !== "string") ||
    (controller && !controller.values.some((value) => value === current))
  )
    return null;
  const label = codexSetup
    ? input.codexSetup.label
    : typeof annotations?.title === "string"
      ? annotations.title
      : key;
  if (form.control === "switch") return { control: "switch", key, label };
  if (form.options) return { control: "select", key, label, options: form.options };
  return {
    control: "text",
    key,
    label,
    secret: isSecretSetting(field),
    placeholder: form.placeholder,
  };
}

/** A switch's shown value: the saved or drafted one, else the schema's decoding default. */
export function switchValue(field: Schema.Top, value: unknown): boolean {
  if (value !== undefined) return value === true;
  return (
    Option.getOrUndefined(Schema.decodeOption(field as Schema.Decoder<unknown>)(undefined)) === true
  );
}

/**
 * Applies a settings draft and name edit to a stored instance. Locked fields and blank secrets
 * keep their saved values; a value the schema rejects stops the save and names the field.
 */
export function planProviderConfigSave(input: {
  readonly instance: ProviderInstanceConfig;
  readonly draft: Readonly<Record<string, string | boolean>>;
  readonly name: string | null;
  readonly locked: ReadonlyArray<string> | undefined;
}): { readonly instance: ProviderInstanceConfig } | { readonly invalidField: string } {
  const { instance, draft, locked } = input;
  const fields = providerClients.get(instance.driver)?.settingsSchema.fields;
  const stored = instance.config;
  const next: Record<string, unknown> =
    stored && typeof stored === "object" ? { ...(stored as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries(draft)) {
    const field = fields?.[key];
    const empty = typeof value === "string" && !value.trim();
    if (locked?.includes(`config.${key}`)) continue;
    if (empty && field && isSecretSetting(field)) continue;
    if (
      empty &&
      field &&
      Schema.resolveAnnotationsKey(field)?.providerSettingsForm?.clearWhenEmpty !== "persist"
    ) {
      delete next[key];
      continue;
    }
    const normalized = typeof value === "string" ? value.trim() : value;
    if (field && Option.isNone(Schema.decodeOption(field as Schema.Decoder<unknown>)(normalized))) {
      const title = Schema.resolveAnnotationsKey(field)?.title;
      return { invalidField: typeof title === "string" ? title : key };
    }
    next[key] = normalized;
  }
  const { displayName, ...rest } = instance;
  const nextName = input.name === null ? displayName : input.name.trim();
  return {
    instance: {
      ...rest,
      ...(Object.keys(draft).length > 0 ? { config: next } : {}),
      ...(nextName ? { displayName: nextName } : {}),
    },
  };
}

/** Whether a custom model id can be saved: new ids must not shadow a listed model. */
export function canSaveCustomModel(input: {
  readonly slug: string;
  readonly editing: string | null;
  readonly custom: ReadonlyArray<CustomModelDefinition>;
  readonly builtIn: ReadonlyArray<{ readonly slug: string }>;
}): boolean {
  const slug = input.slug.trim();
  return (
    slug.length > 0 &&
    (input.editing !== null ||
      (!input.custom.some((model) => model.slug === slug) &&
        !input.builtIn.some((model) => model.slug === slug)))
  );
}

/** The instance with its custom models replaced, in the settings' stored form. */
export function withCustomModels(
  instance: ProviderInstanceConfig,
  models: ReadonlyArray<CustomModelDefinition>,
): ProviderInstanceConfig {
  const config =
    instance.config && typeof instance.config === "object"
      ? (instance.config as Record<string, unknown>)
      : {};
  return { ...instance, config: { ...config, customModels: models.map(toCustomModelSetting) } };
}

/** Adds a model, or renames the one being edited; a blank name falls back to the id. */
export function upsertCustomModel(
  models: ReadonlyArray<CustomModelDefinition>,
  input: { readonly editing: string | null; readonly slug: string; readonly name: string },
): ReadonlyArray<CustomModelDefinition> {
  const slug = input.slug.trim();
  const name = input.name.trim() || (input.editing ?? slug);
  return input.editing !== null
    ? models.map((model) => (model.slug === input.editing ? { ...model, name } : model))
    : [...models, { slug, name, capabilities: null }];
}

const decodeTextGenerator = Schema.decodeUnknownOption(TextGeneratorConfig);

/**
 * The text generator a form describes, or none while invalid. A blank key keeps the saved one
 * only while the endpoint and API type are unchanged.
 */
export function planTextGenerator(input: {
  readonly saved: TextGeneratorConfig | undefined;
  readonly kind: TextGeneratorKind;
  readonly label: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly enabled: boolean;
}): Option.Option<TextGeneratorConfig> {
  const { saved } = input;
  const baseUrl = input.baseUrl.trim();
  const keepKey = saved?.baseUrl === baseUrl && saved.kind === input.kind;
  return decodeTextGenerator({
    kind: input.kind,
    ...(input.label.trim() ? { label: input.label.trim() } : {}),
    baseUrl,
    apiKey: input.apiKey.trim() || (keepKey ? saved.apiKey : ""),
    enabled: input.enabled,
  });
}

/** Selections share ids with provider instances, so a new one avoids those and drivers' defaults. */
export function newTextGeneratorId(
  label: string,
  settings: Pick<ServerSettings, "providerInstances" | "textGenerators">,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId">>,
): ProviderInstanceId {
  const taken = new Set<string>([
    ...Object.keys(settings.providerInstances ?? {}),
    ...Object.keys(settings.textGenerators),
    ...providers.map((provider) => provider.instanceId),
    ...providerClients.definitions.map((definition) => definition.driverKind),
  ]);
  return ProviderInstanceId.make(
    deriveAvailableInstanceId((name) => deriveInstanceId("text", name) || "text", label, taken),
  );
}

/** An edit replaces only a generator that still exists, where the server accepts `{ update }`. */
export function textGeneratorPatch(
  config: TextGeneratorConfig,
  input: { readonly editing: boolean; readonly acceptsUpdates: boolean },
): TextGeneratorConfig | { readonly update: TextGeneratorConfig } {
  return input.editing && input.acceptsUpdates ? { update: config } : config;
}
