// Theme-profile slots - the SMALL, SAFE allowlist of semantic/component colour roles a
// profile may override. Each slot maps to one approved CSS custom property. Disallowed
// roles (text, body, danger/warning/success/error, neutral/base surface, global border,
// disabled, destructive, table rows, component internals) are intentionally NOT slots,
// so a profile can never override them - the allowlist is the enforcement.

import { t } from '../../i18n';
import type { ThemeName } from '../foundations/themes';

export type ThemeProfileSlotKey =
  | 'accent'
  | 'accentStrong'
  | 'focusRing'
  | 'selectionSurface'
  | 'activeSurface';

/** decorative = brand fill (soft visibility floor); indicator = non-text UI (>=3:1);
 *  textSurface = a surface that body text sits on (>=4.5:1). */
export type ThemeProfileSlotKind = 'decorative' | 'indicator' | 'textSurface';

export interface ThemeProfileSlot {
  readonly key: ThemeProfileSlotKey;
  /** The single approved CSS custom property this slot overrides. */
  readonly cssVar: string;
  readonly label: string;
  readonly description: string;
  readonly kind: ThemeProfileSlotKind;
  /** Base themes this slot may override (surface tints are light-only). */
  readonly baseThemes: readonly ThemeName[];
}

export const THEME_PROFILE_SLOTS: readonly ThemeProfileSlot[] = [
  { key: 'accent', cssVar: '--semantic-color-accent', get label() { return t('Accent', 'Акцент'); }, get description() { return t('Decorative brand accent colour.', 'Декоративный акцентный цвет бренда.'); }, kind: 'decorative', baseThemes: ['light', 'dark'] },
  { key: 'accentStrong', cssVar: '--semantic-color-accent-strong', get label() { return t('Accent (strong)', 'Акцент (насыщенный)'); }, get description() { return t('Strong variant of the accent.', 'Насыщенный вариант акцента.'); }, kind: 'decorative', baseThemes: ['light', 'dark'] },
  { key: 'focusRing', cssVar: '--semantic-color-focus-ring', get label() { return t('Focus ring', 'Кольцо фокуса'); }, get description() { return t('Colour of the visible focus indicator.', 'Цвет видимого индикатора фокуса.'); }, kind: 'indicator', baseThemes: ['light', 'dark'] },
  { key: 'selectionSurface', cssVar: '--semantic-color-selection', get label() { return t('Selection surface', 'Поверхность выделения'); }, get description() { return t('Background of selected text.', 'Фон выделения текста.'); }, kind: 'textSurface', baseThemes: ['light'] },
  { key: 'activeSurface', cssVar: '--semantic-color-surface-selected', get label() { return t('Active surface / workspace tint', 'Активная поверхность / тон рабочей области'); }, get description() { return t('Background of the active tab and the workspace panel.', 'Фон активной вкладки и панели рабочей области.'); }, kind: 'textSurface', baseThemes: ['light'] },
];

export const ALLOWED_SLOT_KEYS: readonly ThemeProfileSlotKey[] = THEME_PROFILE_SLOTS.map((s) => s.key);

export function slotByKey(key: string): ThemeProfileSlot | undefined {
  return THEME_PROFILE_SLOTS.find((s) => s.key === key);
}

/** Roles a profile must NEVER override (documented; structurally enforced by the
 *  allowlist - none of these is a slot key or a slot cssVar). */
export const DISALLOWED_ROLE_VARS: readonly string[] = [
  '--semantic-color-text-primary',
  '--semantic-color-text-secondary',
  '--semantic-color-text-muted',
  '--semantic-color-canvas',
  '--semantic-color-surface',
  '--semantic-color-border-default',
  '--semantic-color-status-success-fg',
  '--semantic-color-status-warning-fg',
  '--semantic-color-status-critical-fg',
  '--semantic-color-destructive-bg',
  '--semantic-color-text-disabled',
];
