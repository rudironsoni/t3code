import type { PreviewLoadFailure } from "@t3tools/client-runtime/state/previewTabs";
import { useGT } from "gt-react-native";
import { ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";

/** Web's PreviewUnreachable: the page the server's browser could not load, over the stream. */
export function BrowserLoadFailed(props: {
  readonly failure: PreviewLoadFailure;
  readonly onReload: () => void;
}) {
  const gt = useGT();
  return (
    <ScrollView
      className="absolute inset-0 bg-sheet-solid"
      contentContainerClassName="grow justify-center px-6 py-6"
    >
      <View className="w-full max-w-md self-center">
        <View className="flex-row items-center gap-2">
          <SymbolView
            name="exclamationmark.triangle"
            size={22}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
          <Text textRole="headline" className="shrink font-t3-bold text-foreground">
            {gt`This site can’t be reached`}
          </Text>
        </View>
        <Text textRole="body" className="mt-2 font-sans leading-normal text-foreground-muted">
          {gt`${{ host: props.failure.host }}: ${{ reason: props.failure.reason }}.`}
        </Text>
        <View className="mt-4 self-start">
          <Button tone="primary" label={gt`Reload`} onPress={props.onReload} />
        </View>
        <Text
          textRole="footnote"
          selectable
          className="mt-3 font-sans uppercase tracking-wide text-foreground-muted"
        >
          {props.failure.errorLabel}
        </Text>
      </View>
    </ScrollView>
  );
}
