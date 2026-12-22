// The one-page guide is a file of the documentation, and the page shows the same text: `import guide from 'virtual:guide'`.
// The page may not read files outside src/ (vite.config.ts), so the server puts this one text into it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const ID = 'virtual:guide';
const file = (lang: 'en' | 'ru') => fileURLToPath(new URL(`../docs/wiki/${lang}/short.md`, import.meta.url));
const text = (lang: 'en' | 'ru') => readFileSync(file(lang), 'utf8').replace(/\r\n/g, '\n');

export function guidePlugin(): Plugin {
  return {
    name: 'kanban-guide',
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load(id) {
      if (id !== `\0${ID}`) return undefined;
      // An update of the board changes the text under a running server: the window must not keep the old one.
      this.addWatchFile(file('en'));
      this.addWatchFile(file('ru'));
      return `export default ${JSON.stringify({ en: text('en'), ru: text('ru') })}`;
    },
  };
}
