import { View } from "nitro-ui-renderer";

import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";

const NOOP_SELECT = () => {};

/** An icon action with a spoken name: Nitro views take no label, the native menu overlay does. */
export function LabeledIconButton(props: {
  readonly icon: string;
  readonly label: string;
  /** Side of the square the icon sits in, which is also its tap target. */
  readonly size: number;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      layout={{
        width: props.size,
        height: props.size,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={props.icon} size={13} color={theme.iconSubtle} />
      <MenuOverlay
        items={[]}
        onSelect={NOOP_SELECT}
        accessibilityTitle={props.label}
        onPress={props.onPress}
      />
    </View>
  );
}
