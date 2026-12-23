// ESLint: the base rules without types (tsc already runs in the same check) and the two classic React hook rules.
//
// THE DESIGN SYSTEM HAS A BORDER. The product takes components from its public barrel, never from inner paths, and never
// touches react-aria-components or lucide-react directly. A test would catch that later; the linter shows it on the line.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const LUCIDE = { name: 'lucide-react', message: 'Only inside CtbIcon: use <CtbIcon name=...>.' };
const DESIGN_SYSTEM_IMPORTS = {
  paths: [{ name: 'react-aria-components', message: 'Only inside the design system: take components from its barrel.' }, LUCIDE],
  patterns: [{ regex: '(^|/)design-system/.+', message: 'Import from src/design-system, not from its inner paths.' }],
};

export default defineConfig(
  { ignores: ['node_modules/**', 'dist/**', 'dist-server/**', '.private/**', '.cache/**', 'src/design-system/foundations/tokens/generated/**'] },
  {
    files: ['**/*.{ts,tsx,mjs}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser, ...globals.node } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Security: no code from strings, and no shell for child processes.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: "ImportDeclaration[source.value='node:child_process'] ImportSpecifier[imported.name=/^(exec|execSync)$/]", message: 'Use execFile: exec runs a shell.' },
        { selector: "Property[key.name='shell'][value.value=true]", message: 'Do not run child processes through a shell.' },
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'Card text is untrusted: render it as text.' },
      ],
    },
  },
  { files: ['src/**/*.{ts,tsx}'], ignores: ['src/design-system/**'], rules: { 'no-restricted-imports': ['error', DESIGN_SYSTEM_IMPORTS] } },
  { files: ['src/design-system/**/*.{ts,tsx}'], ignores: ['src/design-system/primitives/CtbIcon/CtbIcon.tsx'], rules: { 'no-restricted-imports': ['error', { paths: [LUCIDE] }] } },
);
