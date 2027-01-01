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
import { mkdirSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const TOKENS_DIR = resolve(here, '../src/design-system/foundations/tokens');
const SRC = resolve(TOKENS_DIR, 'source');
/** A source is a pattern and not a path: a backslash in it escapes the next character, so on Windows too it goes with slashes. */
const from = (file) => resolve(SRC, file).replace(/\\/g, '/');
export const DEFAULT_OUT = resolve(TOKENS_DIR, 'generated');

const HEADER = [
  '/* GENERATED FILE - DO NOT EDIT BY HAND.',
  '   Regenerate with: npm run tokens',
  '   Source: src/design-system/foundations/tokens/source',
  '   Pipeline: Style Dictionary (deterministic, no timestamps). */',
].join('\n');

const SEMANTIC_FILTER = (t) => t.path[0] === 'semantic';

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
      ].join('\n');
    },
  });
}

function lightConfig(outDir) {
  const buildPath = outDir.replace(/\\/g, '/') + '/';
  return {
    log: { verbosity: 'silent' },
    source: [from('primitives.json'), from('semantic.light.json'), from('components.json')],
    platforms: {
      out: {
        transformGroup: 'css',
        buildPath,
        files: [
          { destination: 'theme.css', format: 'ds/css-layered', options: { selector: ':root' } },
          { destination: 'tokens.ts', format: 'ds/ts-manifest' },
        ],
      },
    },
  };
}

function darkConfig(outDir) {
  const buildPath = outDir.replace(/\\/g, '/') + '/';
  return {
    log: { verbosity: 'silent' },
    source: [from('primitives.json'), from('semantic.dark.json')],
    platforms: {
      out: {
        transformGroup: 'css',
        buildPath,
        files: [
          { destination: 'theme.dark.css', format: 'ds/css-layered', options: { selector: '[data-theme="dark"]' }, filter: SEMANTIC_FILTER },
        ],
      },
    },
  };
}

export const GENERATED_FILES = ['theme.css', 'theme.dark.css', 'tokens.ts'];

export async function generate(outDir = DEFAULT_OUT) {
  mkdirSync(outDir, { recursive: true });
  registerFormats();

  await new StyleDictionary(lightConfig(outDir)).buildAllPlatforms();
  await new StyleDictionary(darkConfig(outDir)).buildAllPlatforms();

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
