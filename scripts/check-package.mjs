// What a stranger gets from npm: packs the board, installs the pack into an empty folder and goes the way of a newcomer - demo, own
// projects, first card, agent, update. `npm run check:package`, after `npm run build`. It needs no network and touches nothing
// of yours: the home folder and the projects are made up, in a temporary folder whose name has a space and Cyrillic letters.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const NAME = JSON.parse(readFileSync('package.json', 'utf8')).name;
const npmCli = process.env.npm_execpath;
if (!npmCli) {
  console.error('Run it as `npm run check:package`.');
  process.exit(1);
}
const place = realpathSync.native(mkdtempSync(join(tmpdir(), 'board доска ')));
const dirs = Object.fromEntries(['pack', 'user', 'app', 'elsewhere', 'other'].map((d) => [d, join(place, d)]));
const projects = join(place, 'my projects');
for (const d of [...Object.values(dirs), join(projects, 'shop'), join(projects, 'blog'), join(dirs.other, 'site')]) mkdirSync(d, { recursive: true });

const env = { ...process.env, HOME: dirs.user, USERPROFILE: dirs.user };
for (const name of Object.keys(env)) if (/^(?:KANBAN_|npm_config_|CLAUDE_CONFIG_DIR$|CODEX_HOME$|XDG_)/i.test(name)) delete env[name];
const npm = (args, cwd) => execFileSync(process.execPath, [npmCli, ...args], { cwd, env, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const cli = join(dirs.app, 'node_modules', NAME, 'bin', 'cli.mjs');
const freePort = () => new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

/** Runs a command to its end, whatever the end is. A board that starts instead of answering would never end: it is stopped, and `code` is null. */
const once = (args, cwd) => new Promise((done) => {
  const child = spawn(process.execPath, [cli, ...args], { cwd, env, windowsHide: true });
  const timer = setTimeout(() => child.kill(), 30_000);
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (x) => (out += x));
  child.on('exit', (code) => { clearTimeout(timer); done({ code, out }); });
});

/** Starts the board, waits for the sign-in code and signs in as the page does; `visit` gets a way to ask the server. */
async function board(args, cwd, visit, more = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [cli, ...args, '--port', String(port), '--no-open'], { cwd, env: { ...env, ...more }, windowsHide: true });
  let out = '';
  try {
    const code = await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`No sign-in code in 20 seconds:\n${out}`)), 20_000);
      const read = (x) => {
        out += x;
        const found = /Sign-in code[^:]*: (\S+)/.exec(out);
        if (found) { clearTimeout(timer); done(found[1]); }
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.on('exit', (c) => { clearTimeout(timer); fail(new Error(`The board stopped with ${c}:\n${out}`)); });
    });
    const base = `http://127.0.0.1:${port}`;
    const ask = async (path, { method = 'GET', body, headers = {} } = {}) => {
      const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const text = await r.text();
      return { status: r.status, headers: r.headers, text, json: () => JSON.parse(text) };
    };
    const session = await ask('/api/session', { method: 'POST', body: { code }, headers: { Origin: base } });
    assert.equal(session.status, 200, session.text);
    const human = { Origin: base, 'X-Kanban-Session': session.json().token };
    await visit({ ask, human, port, out: () => out });
  } finally {
    const gone = new Promise((done) => (child.exitCode === null ? child.once('exit', done) : done()));
    child.kill();
    await gone;
  }
}

/** What the page gives to run in another terminal, taken apart as a terminal does it, without `npx` and the name. */
const connectCommand = async ({ ask, human }, project) => {
  const { folders } = (await ask('/api/folders', { headers: human })).json();
  const words = [...folders.find((f) => f.name === project).connect.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  assert.deepEqual(words.slice(0, 2), ['npx', `${NAME}@latest`]);
  return words.slice(2);
};
const toldIn = async ({ ask, human }, project) => (await ask(`/api/tenants/${project}/first-steps`, { headers: human })).json().first_steps.told;
const EVERYONE = ['claude', 'codex', 'cursor', 'opencode'];
const cardsOf = async ({ ask, human }, project) => (await ask(`/api/tenants/${project}/board`, { headers: human })).json().board.cards;
const step = async (what, run) => { await run(); console.log(`  ok  ${what}`); };
const install = () => npm(['install', '--offline', '--no-audit', '--no-fund', '--prefix', dirs.app, tarball], dirs.app);
let tarball;

try {
  await step('the pack holds the board and nothing else', () => {
    const [pack] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', dirs.pack], process.cwd()));
    const strange = pack.files.map((f) => f.path).filter((f) => !/^(?:bin\/cli\.mjs|dist\/(?:index\.html|THIRD-PARTY-LICENSES\.md|assets\/[\w.-]+)|dist-server\/main\.mjs|scripts\/connect\.mjs|config\/economics\.example\.json|package\.json|README\.md|CHANGELOG\.md|LICENSE)$/.test(f));
    assert.deepEqual(strange, []);
    const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
    assert.deepEqual(manifest.dependencies ?? {}, {}, 'the page and the server are built, there is nothing more to install');
    tarball = join(dirs.pack, readdirSync(dirs.pack)[0]);
    console.log(`      ${pack.files.length} files, ${(pack.size / 1e6).toFixed(1)} MB to download`);
  });

  await step('it installs into an empty folder and starts by its name', () => {
    install();
    assert.match(npm(['exec', '--offline', '--prefix', dirs.app, '--', NAME, '--version'], dirs.app), /\d+\.\d+\.\d+/);
  });

  await step('the demo opens with cards, and the page loads all it needs', () => board(['demo'], dirs.elsewhere, async (b) => {
    assert.doesNotMatch(b.out(), /warning/i, 'the first lines are for the human');
    assert.ok((await cardsOf(b, 'shop')).length > 10);
    const page = await b.ask('/');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    const parts = [...page.text.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(parts.length >= 2);
    for (const path of parts) assert.equal((await b.ask(path)).status, 200, path);
    for (const path of ['/package.json', '/config/economics.example.json', '/..%2fpackage.json', '/assets/../../package.json']) assert.equal((await b.ask(path)).status, 404, path);
    assert.equal((await b.ask('//')).status, 400);
    assert.equal((await b.ask('/assets/IBM-Plex-LICENSE.txt')).status, 404, 'a licence is for the reader of the package, not a part of the page');
    assert.equal((await b.ask('/api/tenants/shop/economics', { headers: b.human })).status, 200);
    // Another start of the board does not know where the demo is: the command has to say it.
    const { code, out } = await once(await connectCommand(b, 'shop'), dirs.elsewhere);
    assert.equal(code, 0, out);
    assert.deepEqual(await toldIn(b, 'shop'), EVERYONE);
  }));

  await step('the demo is in the language of the computer, or in the one that is named', async () => {
    const titles = (args) => board(['demo', ...args], dirs.elsewhere, async (b) => assertTitle(await cardsOf(b, 'shop'), args[1] ?? (/^ru/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ru' : 'en')));
    const assertTitle = (cards, lang) => assert.equal(cards.find((c) => c.id === 'K-010').title, { en: 'One-step payment', ru: 'Оплата в один шаг' }[lang]);
    for (const args of [[], ['--lang', 'ru'], ['--lang', 'en']]) await titles(args);
  });

  await step('in the home folder it asks where the projects are', async () => {
    const { code, out } = await once(['--no-open'], dirs.user);
    assert.equal(code, 1);
    assert.match(out, /Name the folder where your projects are/);
  });

  await step('the first card on an own project', () => board([], projects, async (b) => {
    assert.deepEqual((await b.ask('/api/tenants', { headers: b.human })).json().tenants.map((t) => t.name).sort(), ['blog', 'shop']);
    const made = await b.ask('/api/tenants/shop/cards', { method: 'POST', headers: b.human, body: { card: { title: 'First', record: 'Text' } } });
    assert.equal(made.status, 201, made.text);
    assert.ok(existsSync(join(projects, 'shop', 'board', 'tasks.json')));
    assert.deepEqual(await toldIn(b, 'blog'), []);
    const connect = await connectCommand(b, 'blog');
    assert.ok(!connect.includes('--root'), 'the board remembers its folder, and the command stays short');
    const { code, out } = await once(connect, dirs.elsewhere);
    assert.equal(code, 0, out);
    assert.deepEqual(await toldIn(b, 'blog'), EVERYONE);
    const busy = await once(['--port', String(b.port), '--no-open'], projects);
    assert.equal(busy.code, 1);
    assert.match(busy.out, /already runs/);
  }));

  await step('a folder that only the variable names is said in the command', () => board([], dirs.elsewhere, async (b) => {
    const connect = await connectCommand(b, 'site');
    assert.equal(resolve(connect[connect.indexOf('--root') + 1]), dirs.other);
  }, { KANBAN_PROJECTS_ROOT: dirs.other }));

  await step('an agent is connected and sees the card', async () => {
    const { code, out } = await once(['connect', 'shop', '--write'], dirs.elsewhere);
    assert.equal(code, 0, out);
    assert.match(readFileSync(join(projects, 'shop', '.mcp.json'), 'utf8'), /\/mcp\/shop/);
    const help = await once(['connect', '--help'], dirs.elsewhere);
    assert.match(help.out, /Usage: npx ai-delivery-board@latest connect <project>/);
  });

  await step('the costs of a board on a server wait until this computer is connected to one', async () => {
    const help = await once(['costs', '--help'], dirs.elsewhere);
    assert.match(help.out, /Usage: npx ai-delivery-board@latest costs/);
    const { code, out } = await once(['costs'], dirs.elsewhere);
    assert.equal(code, 1, out);
    assert.match(out, /not connected to a server/);
  });

  await step('after an update, from another folder, everything is in its place', async () => {
    rmSync(join(dirs.app, 'node_modules'), { recursive: true });
    install();
    await board([], dirs.elsewhere, async (b) => {
      assert.deepEqual((await cardsOf(b, 'shop')).map((c) => c.title), ['First']);
      const call = await b.ask('/mcp/shop', { method: 'POST', headers: { Accept: 'application/json, text/event-stream' }, body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } } } });
      assert.equal(call.status, 200, call.text);
    });
    assert.ok(existsSync(join(dirs.user, '.ai-delivery-board', 'data')), 'the database is in the home of the user');
    assert.deepEqual(readdirSync(join(dirs.app, 'node_modules', NAME)).sort(), ['CHANGELOG.md', 'LICENSE', 'README.md', 'bin', 'config', 'dist', 'dist-server', 'package.json', 'scripts'], 'nothing is written into the package');
  });

  await step('a board that was started later on another folder does not lead the command astray', () => board([], dirs.elsewhere, async (b) => {
    const root = async () => { const connect = await connectCommand(b, 'blog'); return connect.includes('--root') ? resolve(connect[connect.indexOf('--root') + 1]) : null; };
    assert.equal(await root(), null);
    await board([dirs.other], dirs.elsewhere, async () => assert.equal(await root(), projects));
  }));
  console.log('The package works.');
} finally {
  rmSync(place, { recursive: true, force: true, maxRetries: 5 });
}
