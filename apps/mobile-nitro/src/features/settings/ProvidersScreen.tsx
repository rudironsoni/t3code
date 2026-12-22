import { useAtomValue } from "@effect/atom-react";
import { listedProviders, providerStatusKind } from "@t3tools/client-runtime/provider-setup";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  AuthProvidersManageScope,
  isManagedDriverAllowed,
  type ServerProvider,
} from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useNavigation } from "nitro-ui-navigation";
import type { StackNavigationProp } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { SettingsRoutes } from "../../routes.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { Note, SETTINGS_SECTION_GAP, SettingsPage, TextBlock } from "./controls.tsx";
import {
  settingsConfigPendingAtom,
  type SettingsTarget,
  settingsTargetsAtom,
} from "./EnvironmentPicker.tsx";
import {
  addableDrivers,
  ProviderRow,
  providerStatusLabel,
  useCanBrowseRegistry,
} from "./ProviderSetupScreens.tsx";
import { TextGeneratorsSection } from "./TextGeneratorScreen.tsx";

export function ProvidersScreen() {
  const m = useMessages();
  const targets = useAtomValue(settingsTargetsAtom);
  const configPending = useAtomValue(settingsConfigPendingAtom);
  const providersByEnvironment = useAtomValue(environmentPresentations.providersByEnvironmentAtom);
  return (
    <SettingsPage lazy>
      {targets.length === 0 ? (
        <Note>
          {configPending ? m(msg("Loading…")) : m(msg("Select a connected environment."))}
        </Note>
      ) : null}
      {targets.map((target) => (
        <EnvironmentProviders
          key={target.environmentId}
          target={target}
          providers={(providersByEnvironment.get(target.environmentId) ?? []).filter((provider) =>
            isManagedDriverAllowed(target.serverConfig.managedPolicy, provider.driver),
          )}
        />
      ))}
    </SettingsPage>
  );
}

function EnvironmentProviders(props: {
  readonly target: SettingsTarget;
  readonly providers: ReadonlyArray<ServerProvider>;
}) {
  const { target } = props;
  const { environmentId } = target;
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<SettingsRoutes>>();
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const canBrowse = useCanBrowseRegistry(target);
  const canAdd = canManage && !!settings && (addableDrivers(target).length > 0 || canBrowse);
  const listed = listedProviders(props.providers, settings);
  return (
    <View layout={{ gap: SETTINGS_SECTION_GAP }}>
      <GroupedSection title={target.label}>
        {canManage ? null : (
          <TextBlock
            title={m(msg("Limited permissions"))}
            lines={[
              m(
                msg`This session can view ${{ environment: target.label }}'s providers but can't change their settings.`,
              ),
            ]}
          />
        )}
        {canAdd ? (
          <GroupedRow
            icon="plus"
            title={m(msg("Add provider"))}
            chevron
            onPress={() => navigation.navigate("AddProvider", { environmentId })}
          />
        ) : null}
        {listed.map((provider) => (
          <ProviderRow
            key={provider.instanceId}
            driver={provider.driver}
            iconUrl={provider.iconUrl}
            title={resolveProviderInstanceDisplayName(provider)}
            detail={providerStatusLabel(providerStatusKind(provider), m)}
            onPress={() =>
              navigation.navigate("Provider", { environmentId, instanceId: provider.instanceId })
            }
          />
        ))}
        {listed.length === 0 ? <TextBlock lines={[m(msg("No providers configured."))]} /> : null}
      </GroupedSection>
      {canManage &&
      settings &&
      target.serverConfig.managedPolicy?.limits?.providers?.allowedDrivers === undefined ? (
        <TextGeneratorsSection target={target} settings={settings} />
      ) : null}
    </View>
  );
}
