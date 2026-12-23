import { StackActions, useNavigation } from "@react-navigation/native";
import { Keyboard, Platform } from "react-native";

import { useHardwareBack } from "../../../lib/backHandler";
import { returnToAndroidWorkspaceList } from "../../../lib/android-workspace-navigation";

export function useWorkspaceBackNavigation() {
  const navigation = useNavigation();
  return () => {
    if (Platform.OS === "android") returnToAndroidWorkspaceList(navigation);
    else if (navigation.canGoBack()) navigation.goBack();
    else navigation.dispatch(StackActions.replace("Home"));
  };
}

/** Off for a screen drawn inside the inspector, whose own Back goes back within it. */
export function useAndroidWorkspaceBack(enabled = true) {
  const goBack = useWorkspaceBackNavigation();
  useHardwareBack(enabled && Platform.OS === "android", () => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    else goBack();
    return true;
  });
  return goBack;
}
