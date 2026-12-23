// The server for the npm package: one file of our own code, nothing of Vite and no other packages in it.
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: { ssr: 'server/main.ts', outDir: 'dist-server', target: 'node22', minify: false, rollupOptions: { output: { entryFileNames: '[name].mjs' } } },
});
