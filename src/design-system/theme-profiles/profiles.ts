// Predefined CANDIDATE demo theme profiles. Calm, executive, validated. No loud
// colours, no random palettes, no per-route palettes. Each non-default profile recolours
// only the approved accent / focus / indicator / surface-tint slots. Names and
// descriptions are getters, so that they follow the current language. Values are drawn
// from the neutral/green/blue scales of the tokens.

import { t } from '../../i18n';
import type { ThemeProfile } from './schema';

export const SYSTEM_DEFAULT_PROFILE_ID = 'system-default';

export const DEMO_THEME_PROFILES: readonly ThemeProfile[] = [
  {
    id: 'system-default',
    get name() {
      return t('System profile', 'Системный профиль');
    },
    get description() {
      return t('No overrides: the base light or dark theme as it is.', 'Без переопределений — базовая светлая/тёмная тема как есть.');
    },
    baseThemes: ['light', 'dark'],
    slots: {},
    revision: 1,
  },
  {
    id: 'executive-neutral',
    get name() {
      return t('Executive neutral', 'Исполнительный нейтральный');
    },
    get description() {
      return t('A restrained graphite accent with no colour load.', 'Сдержанный графитовый акцент без цветовой нагрузки.');
    },
    baseThemes: ['light', 'dark'],
    slots: {
      accent: '#68757f',
      accentStrong: '#4e565c',
      focusRing: '#68757f',
      selectionSurface: '#e3e6e7',
      activeSurface: '#f6f7f7',
    },
    revision: 1,
  },
  {
    id: 'calm-green',
    get name() {
      return t('Calm green', 'Спокойный зелёный');
    },
    get description() {
      return t('The base green accent expressed as a profile.', 'Базовый зелёный акцент, выраженный как профиль.');
    },
    baseThemes: ['light', 'dark'],
    slots: {
      accent: '#75b861',
      accentStrong: '#3f8230',
      focusRing: '#5a9e45',
      selectionSurface: '#ddedd7',
      activeSurface: '#eef6ea',
    },
    revision: 1,
  },
  {
    id: 'cold-blue',
    get name() {
      return t('Cold blue', 'Холодный синий');
    },
    get description() {
      return t('A cool blue accent. Light base only.', 'Прохладный синий акцент. В этом срезе — только светлая база.');
    },
    baseThemes: ['light'],
    get ownerNote() {
      return t('The dark base is off: the indicator blue does not reach 3:1 on a dark surface.', 'Тёмная база отключена: индикаторный синий не достигает 3:1 на тёмной поверхности.');
    },
    slots: {
      accent: '#1f6fd6',
      accentStrong: '#0052b4',
      focusRing: '#1f6fd6',
      selectionSurface: '#c5dcf5',
      activeSurface: '#e8f0fb',
    },
    revision: 1,
  },
];

export function themeProfileById(id: string): ThemeProfile | undefined {
  return DEMO_THEME_PROFILES.find((p) => p.id === id);
}
