// ============================================================================
// Design system - PUBLIC BOUNDARY.
// Product code must consume the design system ONLY through this
// barrel: no deep imports, no direct react-aria-components, no direct lucide-react.
// ============================================================================

// Locale provider (React Aria) - re-exported so product code can set locale
// without importing react-aria-components directly.
export { I18nProvider } from 'react-aria-components';

// Component layers
export * from './primitives';
export * from './patterns';

// Foundations - themes
export { THEMES, DEFAULT_THEME, applyTheme, nextTheme } from './foundations/themes';
export type { ThemeName } from './foundations/themes';

// Foundations - generated tokens
export { tokens } from './foundations/tokens/generated/tokens';
