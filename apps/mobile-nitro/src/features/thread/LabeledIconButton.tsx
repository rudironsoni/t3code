import { View } from "nitro-ui-renderer";

import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useTextScale } from "../../ui/typography.ts";

const NOOP_SELECT = () => {};
const ACTION_GLYPH = 13;
const actionLayouts = new Map<number, ReturnType<typeof makeActionLayout>>();

function makeActionLayout(side: number) {
  return { width: side, height: side, alignItems: "center", justifyContent: "center" } as const;
}

/** A message action's square slot: `size` at the default text size, growing with its glyph. */
export function messageActionLayout(size: number, scale: number) {
  const side = size + ACTION_GLYPH * (scale - 1);
  let layout = actionLayouts.get(side);
  if (layout === undefined) {
    layout = makeActionLayout(side);
    actionLayouts.set(side, layout);
  }
  return layout;
}

/** Message actions grow with the timestamp beside them, capped so the row still fits a phone. */
export function useMessageActionScale(): number {
  return Math.min(useTextScale(), 1.5);
}

/** An icon action with a spoken name: Nitro views take no label, the native menu overlay does. */
export function LabeledIconButton(props: {
  readonly icon: string;
  readonly label: string;
  /** Side of the icon's square tap target at the default text size. */
  readonly size: number;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const scale = useMessageActionScale();
  return (
    <View layout={messageActionLayout(props.size, scale)}>
      <Icon name={props.icon} size={ACTION_GLYPH * scale} color={theme.iconSubtle} />
      <MenuOverlay
        items={[]}
        onSelect={NOOP_SELECT}
        accessibilityTitle={props.label}
        onPress={props.onPress}
      />
    </View>
  );
}
