import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { ControlPill } from "../../components/ui/ControlPill";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenScrollView, ScreenScrollViewSurface } from "../../components/ui/ScreenScrollView";
import { Sheet } from "../../components/ui/Sheet";
import { Menu } from "../../components/ui/Menu";
import { useSheetContentBottomInset } from "../../components/ui/useBarInset";

export function useSetupAction() {
  const gt = useGT();
  const m = useMessages();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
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
      Dialog.alert(
        gt`Could not complete setup`,
        errorDisplayMessage(squashAtomCommandFailure(result), m) ??
          gt`The environment request failed.`,
      );
    }
    return null;
  }
  return { pending, run };
}

export function SetupChoice({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  return (
    <Menu
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      actions={options.map((option) => ({
        id: option.value,
        title: option.label,
        state: option.value === value ? "on" : "off",
        attributes: { disabled },
      }))}
      onPressAction={({ nativeEvent }) => {
        if (!disabled) onChange(nativeEvent.event);
      }}
    >
      <View className="items-start gap-1 px-4 py-3">
        <Text className="text-sm text-foreground-muted">{label}</Text>
        <ControlPill
          variant="pill"
          label={options.find((option) => option.value === value)?.label ?? (value || label)}
          disabled={disabled}
        />
      </View>
    </Menu>
  );
}

export function SetupSheet({
  title,
  page,
  children,
  onClose,
  dismissDisabled,
}: {
  readonly title: string;
  readonly page?: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
  readonly dismissDisabled?: boolean;
}) {
  const paddingBottom = useSheetContentBottomInset();
  return (
    <Sheet title={title} onClose={onClose} dismissDisabled={dismissDisabled} fullHeight>
      <ScreenScrollViewSurface value="bg-sheet">
        <ScreenScrollView
          key={page}
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-6 px-5 pt-4"
          contentContainerStyle={{ paddingBottom }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
        >
          {children}
        </ScreenScrollView>
      </ScreenScrollViewSurface>
    </Sheet>
  );
}
