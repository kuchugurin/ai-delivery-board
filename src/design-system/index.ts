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
export * from './composites';
export * from './patterns';

// Foundations - themes
export { THEMES, DEFAULT_THEME, applyTheme, nextTheme } from './foundations/themes';
export type { ThemeName } from './foundations/themes';

// Foundations - generated tokens
export { tokens, cssVar, foundationSpecimen } from './foundations/tokens/generated';
export type { TokenName, FoundationSpecimen } from './foundations/tokens/generated';

// Governance
export { COMPONENT_MATURITY, MATURITY_ORDER, maturityOf } from './governance/maturity';
export type { ComponentMaturity, Maturity, DesignSystemLayer } from './governance/maturity';

// Theme profiles (candidate platform capability - architecture only)
export * from './theme-profiles';
