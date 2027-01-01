// Dev and preview listen on 127.0.0.1:7771 only, with no fallback port. The board API lives inside the server (plugin).
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { guidePlugin } from './server/guide.ts';
import { BUILT_PAGE_HEADERS, PAGE_HEADERS } from './server/start.ts';
import { kanbanApiPlugin } from './server/vite-plugin.ts';
import pkg from './package.json' with { type: 'json' };

const PORT = 7771;

/** The licences of the packages are collected by Vite; the fonts come through CSS, and it does not see them. */
const fontLicense: Plugin = {
  name: 'font-license',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'assets/IBM-Plex-LICENSE.txt', source: readFileSync('node_modules/@fontsource/ibm-plex-sans/LICENSE', 'utf8') });
  },
};


export default defineConfig({
  plugins: [react(), guidePlugin(), kanbanApiPlugin(), fontLicense],
  build: { license: { fileName: 'THIRD-PARTY-LICENSES.md' } },
  define: { __KANBAN_VERSION__: JSON.stringify(pkg.version) },
  // Vite serves every file of this folder by its address. The page needs only its own sources and packages, so the rest is
  // closed: config/, board/, .private/, .cache/ hold prices, session ids and private words.
  // By default Vite lets a page from any port of this computer read the answers. This page needs no such permission.
  server: { host: '127.0.0.1', port: PORT, strictPort: true, cors: false, headers: PAGE_HEADERS, fs: { strict: true, allow: ['index.html', 'src', 'node_modules'] } },
  preview: { host: '127.0.0.1', port: PORT, strictPort: true, cors: false, headers: BUILT_PAGE_HEADERS },
  test: {
    globals: true,
    environment: 'node',
    // Many tests start git, and a busy Windows machine takes seconds to start a process. The limit catches a hang, not slowness.
    testTimeout: 40_000,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
