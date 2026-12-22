// The one-page guide is a file of the documentation, and the page shows the same text: `import guide from 'virtual:guide'`.
// The page may not read files outside src/ (vite.config.ts), so the server puts this one text into it.
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const ID = 'virtual:guide';
const text = (lang: 'en' | 'ru') => readFileSync(new URL(`../docs/wiki/${lang}/short.md`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

export function guidePlugin(): Plugin {
  return {
    name: 'kanban-guide',
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify({ en: text('en'), ru: text('ru') })}` : undefined),
  };
}
