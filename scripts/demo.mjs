// A demo board with made-up data: `npm run demo`. It makes .cache/demo/{shop,billing} (server/demo.ts) and starts the board on it,
// so you can look around without pointing the board at your own projects. Delete .cache/demo to start over.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { runnerImport } from 'vite';

const { makeDemo } = (await runnerImport(resolve('server/demo.ts'))).module;
const child = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ...makeDemo(resolve('.cache/demo')) },
});
child.on('exit', (code) => (process.exitCode = code ?? 0));
