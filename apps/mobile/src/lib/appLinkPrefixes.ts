import Constants from "expo-constants";
import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";

/** The URL prefixes of app links, besides the one this build's own scheme gives. */
export const APP_LINK_PREFIXES = [
  "r3code://",
  "r3code-dev://",
  "r3code-preview://",
  ...(Constants.expoConfig?.extra?.appLinkOrigin ? [Constants.expoConfig.extra.appLinkOrigin] : []),
  DEFAULT_HOSTED_APP_URL,
];
