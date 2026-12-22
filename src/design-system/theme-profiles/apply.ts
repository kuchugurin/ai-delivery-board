// Runtime profile → CSS-variable map. Produces ONLY approved override variables for the
// slots a profile sets, that are valid hex, and that the slot allows on the given base
// theme. The application applies this map as inline custom properties at its root
// boundary - it never edits token source or generated token files at runtime.

import type { ThemeName } from '../foundations/themes';
import type { ThemeProfile } from './schema';
import { slotByKey } from './slots';
import { isValidHex } from './contrast';

export function themeProfileToCssVars(profile: ThemeProfile, baseTheme: ThemeName): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [key, value] of Object.entries(profile.slots) as [string, string][]) {
    const slot = slotByKey(key);
    if (!slot) continue; // unknown slot - never applied
    if (!isValidHex(value)) continue; // invalid hex - never applied
    if (!slot.baseThemes.includes(baseTheme)) continue; // base-incompatible slot - skipped
    vars[slot.cssVar] = value;
  }
  return vars;
}
