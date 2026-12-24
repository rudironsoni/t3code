import {
  providerCustomModels,
  settleCustomModel,
  withoutCustomModel,
} from "@t3tools/client-runtime/custom-models";
import type { ProviderInstanceDescription } from "@t3tools/client-runtime/provider-instance-settings";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";

import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListInputRow } from "../../components/ui/ListInputRow";
import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { SheetFormScrollView } from "../../components/ui/SheetFormScrollView";
import { SettingsSection } from "./components/SettingsSection";
import { type SaveProviderInstance, useFormSave } from "./ProviderSecretSheets";

export function ProviderCustomModelsSection(props: {
  readonly description: ProviderInstanceDescription;
  readonly disabled: boolean;
  /** Null adds one. */
  readonly onOpenModel: (slug: string | null) => void;
}) {
  const gt = useGT();
  const { description } = props;
  const models = providerCustomModels(description);
  if (models === null) return null;
  const managedReason = description.locks?.configKeys.has("customModels")
    ? description.locks.reason
    : undefined;
  const disabled = props.disabled || managedReason !== undefined;
  return (
    <SettingsSection title={gt`Custom models`} separated footer={managedReason}>
      {models.map((model) => (
        <ListRow
          key={model.slug}
          label={model.name}
          description={model.name === model.slug ? undefined : model.slug}
          disabled={disabled}
          onPress={() => props.onOpenModel(model.slug)}
        />
      ))}
      <ListActionRow
        icon="plus"
        label={gt`Add custom model`}
        disabled={disabled}
        onPress={() => props.onOpenModel(null)}
      />
    </SettingsSection>
  );
}

/** Adds a model the provider doesn't list, or renames or removes the one called `slug`. */
export function CustomModelSheet(props: {
  readonly description: ProviderInstanceDescription;
  readonly slug: string | null;
  readonly onSave: SaveProviderInstance;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { description, slug } = props;
  const [form, setForm] = useState(() => {
    const model = providerCustomModels(description)?.find((entry) => entry.slug === slug);
    return { slug: slug ?? "", name: model && model.name !== model.slug ? model.name : "" };
  });
  const { saving, problem, setProblem, submit } = useFormSave(props.onSave, props.onClose);
  const change = (patch: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...patch }));
    setProblem(null);
  };
  return (
    <Sheet
      title={slug === null ? gt`Add custom model` : slug}
      dismissDisabled={saving}
      confirm={{
        label: gt`Save`,
        loading: saving,
        onPress: () => {
          const settled = settleCustomModel(description, slug, form, m);
          if ("problem" in settled) setProblem(settled.problem);
          else void submit(settled.next);
        },
      }}
      onClose={props.onClose}
    >
      <SheetFormScrollView>
        <ListSection separated problem={problem}>
          <ListInputRow
            label={gt`Custom model ID`}
            value={form.slug}
            keyboard="verbatim"
            disabled={saving || slug !== null}
            onChangeText={(text) => change({ slug: text })}
          />
          <ListInputRow
            label={gt`Model name`}
            placeholder={form.slug}
            value={form.name}
            keyboard="verbatim"
            disabled={saving}
            onChangeText={(text) => change({ name: text })}
          />
        </ListSection>
        {slug === null ? null : (
          <ListSection>
            <ListActionRow
              icon="trash"
              tone="danger"
              label={gt`Remove custom model`}
              disabled={saving}
              onPress={() => void submit(withoutCustomModel(description, slug))}
            />
          </ListSection>
        )}
      </SheetFormScrollView>
    </Sheet>
  );
}
