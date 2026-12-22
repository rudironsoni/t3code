import type { PreviewLoadFailure } from "@t3tools/client-runtime/state/previewTabs";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";

/** apps/mobile's BrowserLoadFailed: the page the server's browser could not load, over the stream. */
export function BrowserLoadFailed(props: {
  readonly failure: PreviewLoadFailure;
  readonly onReload: () => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  return (
    <View
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: theme.sheet }}
    >
      {/* Top-aligned: a landscape phone leaves the panel only a few rows tall. */}
      <View
        layout={{
          flex: 1,
          paddingLeft: 24,
          paddingRight: 24,
          paddingTop: 16,
          paddingBottom: 16,
          gap: 8,
        }}
      >
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="exclamationmark.triangle" size={22} color={theme.iconMuted} />
          <Text
            fontSize={18}
            fontWeight="bold"
            color={theme.foreground}
            numberOfLines={0}
            layout={{ flexShrink: 1 }}
          >
            {m(msg("This site can’t be reached"))}
          </Text>
        </View>
        <Text fontSize={15} color={theme.muted} numberOfLines={0}>
          {m(msg`${{ host: props.failure.host }}: ${{ reason: props.failure.reason }}.`)}
        </Text>
        <View layout={{ marginTop: 4, alignItems: "flex-start" }}>
          <Button tone="primary" label={m(msg("Reload"))} onPress={props.onReload} />
        </View>
        <Text fontSize={12} color={theme.muted} numberOfLines={0} layout={{ marginTop: 4 }}>
          {props.failure.errorLabel}
        </Text>
      </View>
    </View>
  );
}
