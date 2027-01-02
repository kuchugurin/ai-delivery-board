// A demo board with made-up data: `npm run demo`, or `npm run demo -- --lang ru`. It makes .cache/demo/{shop,billing}, in Russian .cache/demo-ru
// (server/demo.ts), and starts the board on it, so you can look around without pointing the board at your own projects. Delete the folder to start over.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { runnerImport } from 'vite';

const { demoFolder, langHere, makeDemo } = (await runnerImport(resolve('server/demo.ts'))).module;
// The rest of the command is for Vite.
const rest = process.argv.slice(2);
const named = rest.indexOf('--lang');
const lang = named < 0 ? langHere() : rest.splice(named, 2)[1];
if (lang !== 'en' && lang !== 'ru') {
  console.error('--lang is en or ru.');
  process.exit(1);
}
const child = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), ...rest], {
  stdio: 'inherit',
  env: { ...process.env, ...makeDemo(resolve('.cache', demoFolder(lang)), lang) },
});
child.on('exit', (code) => (process.exitCode = code ?? 0));
