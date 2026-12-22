import { SheetHeader } from "../../components/ui/SheetHeader";
import { useNavigation } from "@react-navigation/native";
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { Button } from "../../components/ui/Button";
import { FitSheet } from "../../components/ui/FitSheet";
import type { SheetHeaderProps } from "../../components/ui/SheetHeader.types";

/** A phone held in landscape: the keyboard leaves these sheets about 130 points under the header. */
export function usePullRequestSheetIsShort() {
  return useWindowDimensions().height < 500;
}

export function PullRequestSheetContent(props: {
  readonly title: string;
  readonly subtitle: string;
  readonly busy?: boolean;
  readonly children: ReactNode;
  /** What the sheet is for: a button under the content, or a checkmark in the header when short. */
  readonly confirm?: SheetHeaderProps["confirm"];
  /** Other actions, before the confirm button. */
  readonly footer?: ReactNode;
}) {
  const navigation = useNavigation();
  const short = usePullRequestSheetIsShort();
  const { confirm, footer } = props;
  return (
    <FitSheet
      avoidsKeyboard
      header={
        <SheetHeader
          title={props.title}
          subtitle={props.subtitle}
          onCancel={() => navigation.goBack()}
          dismissDisabled={props.busy}
          {...(short && confirm ? { confirm } : {})}
        />
      }
      footer={
        short ? undefined : confirm ? (
          <View className="flex-row flex-wrap gap-2">
            {footer ? <View className="grow">{footer}</View> : null}
            <View className="grow">
              <Button fullWidth tone="contrast" {...confirm} />
            </View>
          </View>
        ) : (
          footer
        )
      }
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingTop: short ? 8 : 16,
        paddingBottom: 20,
      }}
    >
      {/* Turning busy would unflatten this wrapper, and moving its mounted children crashes Android. */}
      <View collapsable={false} className="gap-4" pointerEvents={props.busy ? "none" : "auto"}>
        {props.children}
        {short ? footer : null}
      </View>
    </FitSheet>
  );
}
