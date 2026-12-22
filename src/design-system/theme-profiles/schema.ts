// Theme-profile schema + validation. A profile overrides only approved slots; values
// must be valid hex; the affected legibility/visibility pairs must meet contrast
// thresholds (per compatible base theme). Validation is deterministic and dependency-free.

import { t } from '../../i18n';
import type { ThemeName } from '../foundations/themes';
import type { ThemeProfileSlotKey } from './slots';
import { ALLOWED_SLOT_KEYS, slotByKey } from './slots';
import { isValidHex, contrastRatio } from './contrast';

export interface ThemeProfile {
  readonly id: string;
  /** Display name in the current language. */
  readonly name: string;
  readonly description: string;
  /** Base themes this profile is validated for / may apply on. */
  readonly baseThemes: readonly ThemeName[];
  /** Approved slot → hex value. Unknown keys are rejected by validation. */
  readonly slots: Partial<Record<ThemeProfileSlotKey, string>>;
  readonly ownerNote?: string;
  readonly revision: number;
}

export interface ContrastResult {
  readonly id: string;
  readonly label: string;
  readonly base: ThemeName;
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number;
  readonly threshold: number;
  readonly pass: boolean;
}

export interface ThemeProfileValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly overriddenSlots: readonly ThemeProfileSlotKey[];
  readonly contrast: readonly ContrastResult[];
}

// Base-theme reference colours (from the accepted light/dark semantic tokens).
const BASE_REFERENCE: Record<ThemeName, { surface: string; text: string; canvas: string }> = {
  light: { surface: '#ffffff', text: '#1f2528', canvas: '#edf0f1' },
  dark: { surface: '#262b2e', text: '#f6f7f7', canvas: '#16191b' },
};

const THRESHOLD = { decorative: 1.5, indicator: 3, textSurface: 4.5 } as const;

export function validateThemeProfile(profile: ThemeProfile): ThemeProfileValidation {
  const errors: string[] = [];
  const entries = Object.entries(profile.slots) as [string, string][];

  for (const [key, value] of entries) {
    if (!ALLOWED_SLOT_KEYS.includes(key as ThemeProfileSlotKey)) {
      errors.push(t(`Slot is not allowed: ${key}`, `Недопустимый слот: ${key}`));
      continue;
    }
    if (!isValidHex(value)) errors.push(t(`Invalid HEX for slot ${key}: ${value}`, `Некорректный HEX для слота ${key}: ${value}`));
  }

  const contrast: ContrastResult[] = [];
  for (const [key, value] of entries) {
    const slot = slotByKey(key);
    if (!slot || !isValidHex(value)) continue;
    // Validate against each base theme that BOTH the profile and the slot allow.
    for (const base of profile.baseThemes) {
      if (!slot.baseThemes.includes(base)) continue;
      const ref = BASE_REFERENCE[base];
      let foreground: string;
      let background: string;
      const threshold = THRESHOLD[slot.kind];
      if (slot.kind === 'textSurface') {
        foreground = ref.text;
        background = value;
      } else {
        foreground = value;
        background = ref.surface;
      }
      const ratio = contrastRatio(foreground, background);
      contrast.push({
        id: `${key}@${base}`,
        label: `${slot.label} · ${base}`,
        base,
        foreground,
        background,
        ratio,
        threshold,
        pass: ratio >= threshold,
      });
    }
  }

  const valid = errors.length === 0 && contrast.every((c) => c.pass);
  const overriddenSlots = entries
    .map(([k]) => k)
    .filter((k): k is ThemeProfileSlotKey => ALLOWED_SLOT_KEYS.includes(k as ThemeProfileSlotKey));
  return { valid, errors, overriddenSlots, contrast };
}

/** A profile may be applied on a base theme only if it declares compatibility. */
export function isProfileApplicableOnBase(profile: ThemeProfile, base: ThemeName): boolean {
  return profile.baseThemes.includes(base);
}
