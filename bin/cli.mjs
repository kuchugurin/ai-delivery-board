#!/usr/bin/env node
// Old syntax on purpose: an old Node has to get as far as the message.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error('AI Delivery Board needs Node.js 22.15 or newer, and this is ' + process.versions.node + '. Get it at https://nodejs.org');
  process.exit(1);
}
// Node says that its SQLite may change. That is for us to follow, not for the one who has just started the board.
const { emitWarning } = process;
process.emitWarning = (warning, ...rest) => (/SQLite is an experimental/.test(String(warning)) ? undefined : emitWarning.call(process, warning, ...rest));

const { main } = await import('../dist-server/main.mjs');
await main(process.argv.slice(2));
