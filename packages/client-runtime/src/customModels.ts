import type { ProviderInstanceConfig } from "@t3tools/contracts/providerInstance";
import {
  type CustomModelDefinition,
  normalizeCustomModelSlug,
  readCustomModelEntries,
  toCustomModelSetting,
} from "@t3tools/shared/model";
import { type M, mSource, msg } from "gt-i18n";

import {
  type ProviderInstanceDescription,
  withProviderConfig,
} from "./providerInstanceSettings.ts";

type Description = Pick<
  ProviderInstanceDescription,
  "definition" | "instance" | "provider" | "row"
>;

const configRecord = (config: unknown): Record<string, unknown> =>
  config !== null && typeof config === "object" ? (config as Record<string, unknown>) : {};

/** The models an instance adds itself, or null for a provider that takes none. */
export function providerCustomModels({
  definition,
  instance,
  row,
}: Pick<
  Description,
  "definition" | "instance" | "row"
>): ReadonlyArray<CustomModelDefinition> | null {
  // Antigravity runs only what its account catalog lists.
  return row.driver === "antigravity" ||
    definition?.settingsSchema.fields.customModels === undefined
    ? null
    : readCustomModelEntries(configRecord(instance.config).customModels);
}

const withCustomModels = (
  instance: ProviderInstanceConfig,
  models: ReadonlyArray<CustomModelDefinition>,
): ProviderInstanceConfig =>
  withProviderConfig(instance, {
    ...configRecord(instance.config),
    customModels: models.map(toCustomModelSetting),
  });

/** Adds a model, or renames the one called `editing`. A blank name shows the slug. */
export function settleCustomModel(
  description: Description,
  editing: string | null,
  form: { readonly slug: string; readonly name: string },
  resolve: M = mSource,
): { readonly next: ProviderInstanceConfig } | { readonly problem: string } {
  const { instance, provider } = description;
  const models = providerCustomModels(description) ?? [];
  const slug = editing ?? normalizeCustomModelSlug(form.slug);
  if (slug === null) return { problem: resolve(msg("Enter a model slug.")) };
  const name = form.name.trim() || slug;
  if (editing !== null) {
    return {
      next: withCustomModels(
        instance,
        models.map((model) => (model.slug === editing ? { ...model, name } : model)),
      ),
    };
  }
  if (provider?.models.some((model) => !model.isCustom && model.slug === slug)) {
    return { problem: resolve(msg("That model is already built in.")) };
  }
  if (models.some((model) => model.slug === slug)) {
    return { problem: resolve(msg("That custom model is already saved.")) };
  }
  return { next: withCustomModels(instance, [...models, { slug, name, capabilities: null }]) };
}

export const withoutCustomModel = (
  description: Description,
  slug: string,
): ProviderInstanceConfig =>
  withCustomModels(
    description.instance,
    (providerCustomModels(description) ?? []).filter((model) => model.slug !== slug),
  );
