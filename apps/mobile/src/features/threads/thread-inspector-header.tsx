import { useGT } from "gt-react-native";

import { AppBar, type AppBarMenu } from "../../components/ui/AppBar";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useInspectorMaximizeIcon } from "../layout/inspector-bar-store";

/** A thread shown outside its route: in the inspector pane, or presented full screen with a close. */
export type ThreadInspectorPresentation =
  | { readonly onMaximize: () => void; readonly onBack?: () => void }
  | { readonly onClose: () => void };

export function ThreadInspectorHeader(
  props: ThreadInspectorPresentation & {
    readonly title: string;
    readonly subtitle?: string;
    readonly activityMenu?: AppBarMenu | null;
  },
) {
  const gt = useGT();
  const maximize = useInspectorMaximizeIcon();
  const menus = props.activityMenu ? [props.activityMenu] : [];
  if ("onMaximize" in props) {
    return (
      <AppBar
        title={props.title}
        subtitle={props.subtitle}
        onBack={props.onBack}
        menus={menus}
        actions={[
          {
            accessibilityLabel: maximize.maximized ? gt`Restore panel` : gt`Maximize thread`,
            icon: maximize.icon,
            onPress: props.onMaximize,
          },
        ]}
      />
    );
  }
  return (
    <SheetHeader
      title={props.title}
      subtitle={props.subtitle}
      onClose={props.onClose}
      menus={menus}
      accessibilityLabel={gt`Close thread`}
    />
  );
}
