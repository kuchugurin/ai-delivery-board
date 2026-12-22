// Theme profiles - CANDIDATE platform capability (architecture only).
// Public boundary: schema, allowed slots, validation/contrast, demo profiles and the
// CSS-variable mapping. The application owns runtime selection and applies validated
// overrides at its root boundary. Not stable; there is no full editor yet.

export type {
  ThemeProfileSlot,
  ThemeProfileSlotKey,
  ThemeProfileSlotKind,
} from './slots';
export {
  THEME_PROFILE_SLOTS,
  ALLOWED_SLOT_KEYS,
  slotByKey,
  DISALLOWED_ROLE_VARS,
} from './slots';
export { isValidHex, parseHex, normalizeHex, relativeLuminance, contrastRatio } from './contrast';
export type { ThemeProfile, ThemeProfileValidation, ContrastResult } from './schema';
export { validateThemeProfile, isProfileApplicableOnBase } from './schema';
export { themeProfileToCssVars } from './apply';
export { DEMO_THEME_PROFILES, SYSTEM_DEFAULT_PROFILE_ID, themeProfileById } from './profiles';

/** Maturity of the theme-profile capability (promotion to stable requires a maintainer review). */
export const THEME_PROFILE_MATURITY = 'candidate' as const;
