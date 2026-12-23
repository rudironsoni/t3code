import { StackActions, useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useEffectEvent } from "react";
import { BackHandler, Keyboard, Platform } from "react-native";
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
  // BackHandler calls the newest listener first; one re-registered on each render would take Back
  // from the inspector opened over this screen.
  const onBack = useEffectEvent(() => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    else goBack();
    return true;
  });
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !enabled) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => onBack());
      return () => subscription.remove();
    }, [enabled]),
  );
  return goBack;
}
