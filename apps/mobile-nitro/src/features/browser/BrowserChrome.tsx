import { resolveBrowserAddressEdit } from "@t3tools/client-runtime/browser-address-edit";
import { isDarkThemeColor, themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { msg } from "gt-i18n";
import { type ReactNode, useRef, useState } from "react";
import { Platform } from "nitro-ui-core";
import { LiquidGlassView } from "nitro-ui-glass";
import { Text, TextInput, type TextInputRef, useKeyboardInset, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";

const ROW_HEIGHT = 56;
const FIELD_HEIGHT = 44;
const ROUND_BUTTON = 40;

export type BrowserBarProps = {
  readonly url: string;
  readonly editable: boolean;
  readonly canGoBack: boolean;
  readonly onClose: () => void;
  readonly onBack: () => void;
  readonly onReload: () => void;
  readonly onSubmit: (value: string) => void;
  readonly trailing?: ReactNode;
  /** The page's theme or background color; the app's sheet color until the page reports one. */
  readonly pageColor?: string | null;
};

/**
 * apps/mobile's BrowserChrome for a full-screen browser: Safari's bar above the page, tinted by
 * `pageColor`, with round glass controls and the address in a glass capsule. The RN app's bar
 * also shrinks to a host pill while the page scrolls down; here it stays expanded.
 */
export function BrowserChrome(props: {
  readonly bar: BrowserBarProps;
  readonly children: ReactNode;
}) {
  const insets = useSafeArea("top", "left", "right");
  const bottomInset = useBottomInset();
  const theme = useTheme();
  const surface = props.bar.pageColor || theme.sheetSolid;
  return (
    <View
      layout={{ flex: 1, paddingLeft: insets.left, paddingRight: insets.right }}
      style={{ background: surface }}
    >
      <BrowserBar {...props.bar} surface={surface} topInset={insets.top} />
      <View layout={{ flex: 1, paddingBottom: bottomInset }}>{props.children}</View>
    </View>
  );
}

function BrowserBar(
  props: BrowserBarProps & { readonly surface: string; readonly topInset: number },
) {
  const dark = isDarkThemeColor(props.surface);
  const ink = dark ? "#ffffff" : "#000000";
  const scheme = dark ? "dark" : "light";
  // Bumping it remounts the address field, which leaves editing.
  const [fieldRound, setFieldRound] = useState(0);
  const leaveField = (action: () => void) => () => {
    setFieldRound((round) => round + 1);
    action();
  };
  return (
    <View
      layout={{
        paddingTop: props.topInset,
        height: props.topInset + ROW_HEIGHT,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 12,
        paddingRight: 12,
      }}
      style={{ background: props.surface }}
    >
      <RoundButton icon="xmark" ink={ink} scheme={scheme} onPress={leaveField(props.onClose)} />
      {props.canGoBack ? (
        <RoundButton
          icon="chevron.left"
          ink={ink}
          scheme={scheme}
          onPress={leaveField(props.onBack)}
        />
      ) : null}
      <LiquidGlassView
        interactive
        colorScheme={scheme}
        style={{
          cornerRadius: FIELD_HEIGHT / 2,
          ...(Platform.OS === "android"
            ? {
                background: themeColorWithAlpha(ink, scheme === "dark" ? 0.1 : 0.06),
                borderWidth: 1,
                borderColor: themeColorWithAlpha(ink, scheme === "dark" ? 0.14 : 0.1),
              }
            : {}),
        }}
        layout={{
          flex: 1,
          minWidth: 0,
          height: FIELD_HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: 14,
        }}
      >
        <AddressField
          // A new page leaves editing and shows its host.
          key={`${fieldRound}:${props.url}`}
          url={props.url}
          editable={props.editable}
          ink={ink}
          onSubmit={props.onSubmit}
        />
        <Pressable
          onPress={() => {
            if (!props.editable) return;
            setFieldRound((round) => round + 1);
            props.onReload();
          }}
          layout={{
            width: 36,
            height: FIELD_HEIGHT,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon
            name="arrow.clockwise"
            size={16}
            color={themeColorWithAlpha(ink, props.editable ? 0.85 : 0.35)}
          />
        </Pressable>
      </LiquidGlassView>
      {props.trailing}
    </View>
  );
}

/** The host until tapped, like Safari; editing starts from the full URL on one line. */
function AddressField(props: {
  readonly url: string;
  readonly editable: boolean;
  readonly ink: string;
  readonly onSubmit: (value: string) => void;
}) {
  const m = useMessages();
  const [editing, setEditing] = useState(false);
  const field = useRef<TextInputRef | null>(null);
  const hadFocus = useRef(false);
  // Android reports no blur for a tap elsewhere, so a docked keyboard closing ends the edit.
  // A full-screen landscape keyboard reports no inset; Go, Back, Reload or a new page end it.
  const keyboardInset = useKeyboardInset();
  const [keyboardSeen, setKeyboardSeen] = useState(false);
  if (editing && keyboardInset > 0 && !keyboardSeen) setKeyboardSeen(true);
  if (editing && keyboardInset === 0 && keyboardSeen) {
    setKeyboardSeen(false);
    setEditing(false);
  }
  if (editing && props.editable) {
    return (
      <TextInput
        defaultValue={props.url}
        placeholder={m(msg("Enter a URL"))}
        autoCorrect={false}
        returnKeyType="go"
        blurOnSubmit
        // A pasted line break must not end the address early; Go submits it below.
        onBeforeTextChange={(edit) => resolveBrowserAddressEdit(edit).nextText}
        // Re-renders reattach this callback; only a newly mounted input takes focus.
        ref={(input) => {
          if (input === null || input === field.current) return;
          field.current = input;
          input.focus();
        }}
        onSubmitEditing={(change) => {
          setKeyboardSeen(false);
          setEditing(false);
          props.onSubmit(change.text);
        }}
        // Where losing focus reports a selection change, that ends the edit too. One can
        // arrive before focus lands, so "not focused" means blurred only after it had focus.
        onSelectionChanged={() => {
          const input = field.current;
          if (input === null) return;
          if (input.isFocused) hadFocus.current = true;
          else if (hadFocus.current) setEditing(false);
        }}
        layout={{ flex: 1, minWidth: 0, height: FIELD_HEIGHT }}
      />
    );
  }
  return (
    <Pressable
      onPress={() => {
        if (!props.editable) return;
        field.current = null;
        hadFocus.current = false;
        setEditing(true);
      }}
      layout={{ flex: 1, minWidth: 0, height: FIELD_HEIGHT, justifyContent: "center" }}
    >
      <Text
        fontSize={15}
        color={themeColorWithAlpha(props.ink, props.url ? 0.85 : 0.45)}
        numberOfLines={1}
        iosRenderer="label"
      >
        {hostOf(props.url) || m(msg("Enter a URL"))}
      </Text>
    </Pressable>
  );
}

/** A round glass control in the bar, such as close, back, tabs or the tab's menu. */
export function RoundButton(props: {
  readonly icon: string;
  readonly ink: string;
  readonly scheme: "light" | "dark";
  readonly onPress?: () => void;
  readonly children?: ReactNode;
}) {
  const content = (
    <LiquidGlassView
      interactive
      colorScheme={props.scheme}
      style={{
        cornerRadius: ROUND_BUTTON / 2,
        ...(Platform.OS === "android"
          ? {
              background: themeColorWithAlpha(props.ink, props.scheme === "dark" ? 0.1 : 0.06),
              borderWidth: 1,
              borderColor: themeColorWithAlpha(props.ink, props.scheme === "dark" ? 0.14 : 0.1),
            }
          : {}),
      }}
      layout={{
        width: ROUND_BUTTON,
        height: ROUND_BUTTON,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={props.icon} size={17} color={props.ink} />
      {props.children}
    </LiquidGlassView>
  );
  return props.onPress ? <Pressable onPress={props.onPress}>{content}</Pressable> : content;
}

/** The ink a control on `surface` draws with. */
export function browserInk(surface: string) {
  const dark = isDarkThemeColor(surface);
  return {
    ink: dark ? "#ffffff" : "#000000",
    scheme: dark ? ("dark" as const) : ("light" as const),
  };
}

function hostOf(value: string): string {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}
