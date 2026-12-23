import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { createContext, use } from "react";

type AppNavigation = Pick<NavigationProp<ReactNavigation.RootParamList>, "dispatch" | "navigate">;

/** The app's navigation, for content drawn in the sidebar's own stack, which has none of its routes. */
export const AppNavigationContext = createContext<AppNavigation | null>(null);

/** Opens the app's routes from a thread list, wherever it is drawn. */
export function useAppNavigation(): AppNavigation {
  const navigation = useNavigation();
  return use(AppNavigationContext) ?? navigation;
}
