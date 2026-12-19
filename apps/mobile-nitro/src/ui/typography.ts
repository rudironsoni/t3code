import { Platform } from "nitro-ui-core";

import { DEFAULT_BASE_FONT_SIZE } from "../state/preferences.logic.ts";
import { useAppearanceTypography, useSystemTextScale } from "./fonts.ts";

/** apps/mobile's MOBILE_TYPOGRAPHY: the text roles at the default 16 pt base size. */
const TEXT_ROLES = {
  micro: 11,
  caption: 12,
  label: 13,
  footnote: 14,
  body: 16,
  headline: 18,
  title: 21,
} as const;

export type TextRole = keyof typeof TEXT_ROLES;

/** A role's size at the default text size; the renderer scales every Text to the reader's. */
export function useTextRoles(): (role: TextRole) => number {
  return (role) => TEXT_ROLES[role];
}

/**
 * How much larger than its given size text draws: the reader's text size times the system's. Views
 * sized to a line of text, like a row's minimum line height, scale with it.
 */
export function useTextScale(): number {
  const { appearance } = useAppearanceTypography();
  return (appearance.baseFontSize / DEFAULT_BASE_FONT_SIZE) * useSystemTextScale();
}

/** From this text scale a row's title takes a line of its own; iOS's largest non-accessibility size is 1.35. */
export const STACKED_TEXT_SCALE = 1.5;

/**
 * The text scale for a native text view the renderer does not size, like the composer's editor.
 * Android's sp sizes apply the system text size themselves; iOS needs it applied here.
 */
export function useNativeTextScale(): number {
  const { appearance } = useAppearanceTypography();
  const system = useSystemTextScale();
  const app = appearance.baseFontSize / DEFAULT_BASE_FONT_SIZE;
  return Platform.OS === "ios" ? app * system : app;
}

/**
 * apps/mobile's Tailwind spacing on iOS, where its rem is 14 pt (metro.config.js), so `px-4` is
 * 14 and `min-h-14` 49. Android keeps the 16 pt scale its screens were tuned to.
 */
export function rem(units: number): number {
  return Platform.OS === "ios" ? units * 14 : units * 16;
}
