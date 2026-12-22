// Design system - Style Dictionary token build.
//
// Produces deterministic generated outputs (no timestamps). References are
// emitted as CSS custom-property references (var(--ref)) so the cascade
// component -> semantic -> primitive resolves at runtime and theme switching
// works by only overriding semantic tokens under [data-theme="dark"].
//
// Run with: npm run tokens

import StyleDictionary from 'style-dictionary';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const TOKENS_DIR = resolve(here, '../src/design-system/foundations/tokens');
const SRC = resolve(TOKENS_DIR, 'source');
export const DEFAULT_OUT = resolve(TOKENS_DIR, 'generated');

const HEADER = [
  '/* GENERATED FILE - DO NOT EDIT BY HAND.',
  '   Regenerate with: npm run tokens',
  '   Source: src/design-system/foundations/tokens/source',
  '   Pipeline: Style Dictionary (deterministic, no timestamps). */',
].join('\n');

const SEMANTIC_FILTER = (t) => t.path[0] === 'semantic';
const COMPONENT_FILTER = (t) => t.path[0] === 'component';

function refToVar(raw) {
  return String(raw).replace(/\{([^}]+)\}/g, (_m, p) => `var(--${p.trim().replace(/\./g, '-')})`);
}

let registered = false;
function registerFormats() {
  if (registered) return;
  registered = true;

  // CSS custom properties wrapped in @layer tokens; references -> var(--ref).
  StyleDictionary.registerFormat({
    name: 'ds/css-layered',
    format: ({ dictionary, options }) => {
      const selector = options.selector ?? ':root';
      const body = dictionary.allTokens
        .map((t) => {
          const raw = t.original?.value;
          const v = typeof raw === 'string' && raw.includes('{') ? refToVar(raw) : t.value;
          return `    --${t.name}: ${v};`;
        })
        .join('\n');
      return `${HEADER}\n@layer tokens {\n  ${selector} {\n${body}\n  }\n}\n`;
    },
  });

  // TypeScript manifest of resolved values.
  StyleDictionary.registerFormat({
    name: 'ds/ts-manifest',
    format: ({ dictionary }) => {
      const entries = dictionary.allTokens
        .map((t) => `  ${JSON.stringify(t.name)}: ${JSON.stringify(String(t.value))},`)
        .join('\n');
      return [
        HEADER,
        'export const tokens = {',
        entries,
        '} as const;',
        '',
        'export type TokenName = keyof typeof tokens;',
        '',
        'export function cssVar(name: TokenName): string {',
        '  return `var(--${name})`;',
        '}',
        '',
      ].join('\n');
    },
  });

  // Flat JSON of resolved values (filtered per file).
  StyleDictionary.registerFormat({
    name: 'ds/json-flat',
    format: ({ dictionary }) => {
      const obj = {};
      for (const t of dictionary.allTokens) obj[t.name] = String(t.value);
      return `${JSON.stringify(obj, null, 2)}\n`;
    },
  });
}

function lightConfig(outDir) {
  const buildPath = outDir.replace(/\\/g, '/') + '/';
  return {
    log: { verbosity: 'silent' },
    source: [resolve(SRC, 'primitives.json'), resolve(SRC, 'semantic.light.json'), resolve(SRC, 'components.json')],
    platforms: {
      out: {
        transformGroup: 'css',
        buildPath,
        files: [
          { destination: 'theme.css', format: 'ds/css-layered', options: { selector: ':root' } },
          { destination: 'tokens.ts', format: 'ds/ts-manifest' },
          { destination: 'tokens-light-all.json', format: 'ds/json-flat' },
          { destination: 'semantic-light.json', format: 'ds/json-flat', filter: SEMANTIC_FILTER },
          { destination: 'component-tokens.json', format: 'ds/json-flat', filter: COMPONENT_FILTER },
        ],
      },
    },
  };
}

function darkConfig(outDir) {
  const buildPath = outDir.replace(/\\/g, '/') + '/';
  return {
    log: { verbosity: 'silent' },
    source: [resolve(SRC, 'primitives.json'), resolve(SRC, 'semantic.dark.json')],
    platforms: {
      out: {
        transformGroup: 'css',
        buildPath,
        files: [
          { destination: 'theme.dark.css', format: 'ds/css-layered', options: { selector: '[data-theme="dark"]' }, filter: SEMANTIC_FILTER },
          { destination: 'semantic-dark.json', format: 'ds/json-flat', filter: SEMANTIC_FILTER },
        ],
      },
    },
  };
}

export const GENERATED_FILES = [
  'theme.css',
  'theme.dark.css',
  'tokens.ts',
  'tokens-light-all.json',
  'semantic-light.json',
  'semantic-dark.json',
  'component-tokens.json',
  'foundation-specimen.json',
  'index.ts',
];

export async function generate(outDir = DEFAULT_OUT) {
  mkdirSync(outDir, { recursive: true });
  registerFormats();

  await new StyleDictionary(lightConfig(outDir)).buildAllPlatforms();
  await new StyleDictionary(darkConfig(outDir)).buildAllPlatforms();

  const all = JSON.parse(readFileSync(resolve(outDir, 'tokens-light-all.json'), 'utf8'));
  const lightSem = JSON.parse(readFileSync(resolve(outDir, 'semantic-light.json'), 'utf8'));
  const darkSem = JSON.parse(readFileSync(resolve(outDir, 'semantic-dark.json'), 'utf8'));

  const pick = (prefix) =>
    Object.keys(all)
      .filter((k) => k.startsWith(prefix))
      .map((name) => ({ name, cssVar: `--${name}`, value: all[name] }));

  const specimen = {
    generatedBy: 'npm run tokens (Style Dictionary)',
    doNotEdit: true,
    note: 'Generated; do not hand-edit.',
    layers: ['reset', 'tokens', 'base', 'components', 'patterns', 'utilities', 'overrides'],
    themes: ['light', 'dark'],
    neutralScale: pick('color-neutral-'),
    scales: {
      green: pick('color-green-'),
      red: pick('color-red-'),
      amber: pick('color-amber-'),
      blue: pick('color-blue-'),
    },
    semantics: Object.keys(lightSem).map((name) => ({
      name,
      cssVar: `--${name}`,
      light: lightSem[name],
      dark: darkSem[name],
    })),
    typography: {
      families: { sans: all['font-family-sans'], mono: all['font-family-mono'] },
      sizes: pick('font-size-'),
      weights: pick('font-weight-'),
      lineHeights: pick('font-line-height-'),
    },
    spacing: pick('space-'),
    radii: pick('radius-'),
    iconSizes: pick('size-icon-'),
    controlHeights: pick('size-control-'),
  };
  writeFileSync(resolve(outDir, 'foundation-specimen.json'), `${JSON.stringify(specimen, null, 2)}\n`);

  const indexTs = [
    HEADER,
    "import specimen from './foundation-specimen.json';",
    "export { tokens, cssVar } from './tokens';",
    "export type { TokenName } from './tokens';",
    'export const foundationSpecimen = specimen;',
    'export type FoundationSpecimen = typeof specimen;',
    '',
  ].join('\n');
  writeFileSync(resolve(outDir, 'index.ts'), indexTs);

  return GENERATED_FILES;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generate()
    .then((files) => console.log('[tokens] generated', files.length, 'files into', DEFAULT_OUT))
    .catch((err) => {
      console.error('[tokens] FAILED');
      console.error(err);
      process.exit(1);
    });
}
