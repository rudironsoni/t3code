import Constants from "expo-constants";

const appVariant = Constants.expoConfig?.extra?.appVariant;

export const T3_CODE_BRAND_MARK_SOURCE =
  appVariant === "development"
    ? require("../../assets/r3code-development.png")
    : appVariant === "preview"
      ? require("../../assets/r3code-preview.png")
      : require("../../assets/r3code-production.png");
