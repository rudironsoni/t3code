import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  TextGeneratorConfig,
  type ServerSettings,
  type TextGeneratorKind,
} from "@t3tools/contracts/settings";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { providerClients } from "./providerClients.ts";

/**
 * A new text generator id. Selections name a text generator by the same id as a provider
 * instance, so it must not match a configured instance, a driver's default instance, or
 * another text generator.
 */
export function nextTextGeneratorId(
  base: string,
  settings: Pick<ServerSettings, "providerInstances" | "textGenerators">,
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId">>,
): ProviderInstanceId {
  const taken = new Set<string>([
    ...Object.keys(settings.providerInstances),
    ...Object.keys(settings.textGenerators),
    ...providers.map((provider) => provider.instanceId),
    ...providerClients.definitions.map((definition) => definition.driverKind),
  ]);
  let id = base;
  for (let suffix = 2; taken.has(id); suffix += 1) {
    id = `${base}-${suffix}`;
  }
  return ProviderInstanceId.make(id);
}

const decodeTextGenerator = Schema.decodeUnknownOption(TextGeneratorConfig);

/** Whether the saved key still belongs to what the form describes, so it is never sent elsewhere. */
export const keepsTextGeneratorKey = (
  saved: TextGeneratorConfig | undefined,
  form: { readonly kind: TextGeneratorKind; readonly baseUrl: string },
): saved is TextGeneratorConfig =>
  saved?.baseUrl === form.baseUrl.trim() && saved.kind === form.kind;

/** The text generator a form describes, or none while its base URL is not valid. */
export function planTextGenerator(
  saved: TextGeneratorConfig | undefined,
  form: {
    readonly kind: TextGeneratorKind;
    readonly label: string;
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly enabled: boolean;
  },
): Option.Option<TextGeneratorConfig> {
  const label = form.label.trim();
  return decodeTextGenerator({
    kind: form.kind,
    ...(label ? { label } : {}),
    baseUrl: form.baseUrl.trim(),
    apiKey: form.apiKey.trim() || (keepsTextGeneratorKey(saved, form) ? saved.apiKey : ""),
    enabled: form.enabled,
  });
}
