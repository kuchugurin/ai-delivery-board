// The way from an empty board to the first card: what the board tells the page about the folders and the agents, and what the page makes of it. The command
// that the page gives is really run here: what it writes is what the page has promised.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FirstSteps, Folder } from '../src/api/client';
import { setLangResolver } from '../src/i18n';
import { dayWords, everyAgent, filesOf, firstWords, callerWords, isForMe, isOver, isTold, offered, restWords, statesOf, toldWords } from '../src/shell/steps';
import { createApiHandler } from '../server/api';
import { BoardDb } from '../server/db';
import { appendActivity } from '../server/activity';
import type { ActivityFacts } from '../server/activity';
import { Callers, firstSteps, foldersOf, fromClone, fromPackage, typed, typedName } from '../server/first-steps';
import { Store } from '../server/store';
import { changeTimeline } from '../src/domain/timeline';
import { HUMAN_GATE, emptyBoard } from '../src/domain/board';
import { asHuman, http, signedIn } from './helpers';

const SLOW = 40_000;
const place = realpathSync.native(mkdtempSync(join(tmpdir(), 'kanban-first-')));
afterAll(() => rmSync(place, { recursive: true, force: true }));
afterEach(() => setLangResolver(() => 'en'));

const facts = (more: Partial<FirstSteps> = {}): FirstSteps => ({ begun: false, made: 0, told: [], mine: false, claude_md: false, git: true, caller: null, ...more });
const caller = (asked: boolean, name: string | null = 'claude-code 2.1') => ({ name, at: '2026-12-27T10:00:00.000Z', asked });

describe('which step waits for the person', () => {
  it('one after another, and none once the agent has used the board', () => {
    expect(statesOf(false, null)).toEqual(['waits', 'later', 'later']);
    expect(statesOf(true, null)).toEqual(['done', 'waits', 'later']);
    expect(statesOf(true, facts())).toEqual(['done', 'waits', 'later']);
    expect(statesOf(true, facts({ told: ['claude'] }))).toEqual(['done', 'done', 'waits']);
    expect(statesOf(true, facts({ told: ['claude'], caller: caller(false) }))).toEqual(['done', 'done', 'waits']);
    expect(statesOf(true, facts({ told: ['claude'], caller: caller(true) }))).toEqual(['done', 'done', 'done']);
  });
  it('an agent that has come without the command has been told all the same', () => {
    expect(isTold(facts({ caller: caller(false) }))).toBe(true);
    expect(statesOf(true, facts({ caller: caller(true) }))).toEqual(['done', 'done', 'done']);
    expect([isTold(null), isTold(facts())]).toEqual([false, false]);
  });
  it('they give way to a board where work has begun, and after "Connect an agent" to a new card only', () => {
    expect([facts(), facts({ begun: true }), facts({ begun: true, made: 1 })].map((f) => isOver(f, null))).toEqual([false, true, true]);
    // Asked for from a board that had three cards once: a limit that was changed since then says nothing, and a card made before the page knew of it does.
    expect([3, 4].map((made) => isOver(facts({ begun: true, made }), 3))).toEqual([false, true]);
    expect(isOver(facts({ begun: true }), 0)).toBe(false);
  });
  it('"only for me" holds for the next folder, and is taken off for one folder alone', () => {
    const ticks = new Map([['shop', true], ['admin', false]]);
    expect(['shop', 'admin', 'site'].map((f) => isForMe(ticks, f, facts()))).toEqual([true, false, true]);
    expect(isForMe(new Map([['shop', false]]), 'site', facts())).toBe(false);
    // The command was run like that before, and nobody has said anything since.
    expect([isForMe(new Map(), 'shop', facts({ mine: true })), isForMe(new Map([['shop', false]]), 'shop', facts({ mine: true })), isForMe(new Map(), 'shop', null)]).toEqual([true, false, false]);
    expect(isForMe(ticks, 'shop', facts({ git: false, mine: true }))).toBe(false);
  });
  it('a folder nobody has chosen waits, whatever is known about it', () => {
    expect(statesOf(false, facts({ told: ['claude'], caller: caller(true) }))).toEqual(['waits', 'later', 'later']);
  });
});

describe('which folders are offered', () => {
  const folder = (name: string, git = true, itself = false): Folder => ({ name, git, itself, connect: '', changed: '2026-12-27T10:00:00.000Z' });
  const names = (o: ReturnType<typeof offered>) => [o.first, o.rest].map((x) => x.map((f) => f.name));

  it('those with cards, then those with git in the order they came, five at once; the rest is behind a press', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => folder(n));
    expect(names(offered([folder('notes', false), ...many, folder('old', false)], new Map([['f', 3], ['a', 0]])))).toEqual([['f', 'a', 'b', 'c', 'd'], ['e', 'notes', 'old']]);
  });
  it('a folder without git that has cards is a project', () => {
    expect(names(offered([folder('shop'), folder('notes', false)], new Map([['notes', 1]])))).toEqual([['notes', 'shop'], []]);
  });
  it('the code of the board goes to the rest, unless there are cards for it', () => {
    const list = [folder('board', true, true), folder('shop')];
    expect(names(offered(list, new Map()))).toEqual([['shop'], ['board']]);
    expect(names(offered(list, new Map([['board', 2]])))).toEqual([['board', 'shop'], []]);
    expect(names(offered([folder('board', true, true)], new Map()))).toEqual([['board'], []]);
    // Fresh from its download, and still not the project: also where nothing else has git.
    expect(names(offered([folder('board', true, true), folder('shop', false)], new Map()))).toEqual([['shop', 'board'], []]);
  });
  it('when there is no git anywhere, all of them', () => {
    const plain = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => folder(n, false));
    expect(names(offered(plain, new Map()))).toEqual([plain.map((f) => f.name), []]);
    expect(names(offered([], new Map()))).toEqual([[], []]);
  });
  it('the words about the rest say "without git" only when none of them has it', () => {
    expect([restWords([folder('a', false)]), restWords([folder('a', false), folder('b', false)]), restWords([folder('a'), folder('b', false)])]).toEqual(['1 more folder without git', '2 more folders without git', '2 more folders']);
    setLangResolver(() => 'ru');
    expect([1, 3, 5].map((n) => restWords(Array.from({ length: n }, (_, i) => folder(String(i), false))))).toEqual(['Ещё 1 папка без git', 'Ещё 3 папки без git', 'Ещё 5 папок без git']);
  });
});

it('the day of the last work is said by the calendar, not by hours', () => {
  const now = new Date(2026, 11, 27, 0, 30);
  const at = (...d: [number, number, number, number, number]) => dayWords(new Date(...d).toISOString(), now);
  expect([at(2026, 11, 27, 0, 5), at(2026, 11, 26, 23, 59), at(2026, 11, 26, 0, 1), at(2026, 11, 25, 23, 59), at(2025, 10, 22, 12, 0), at(2026, 11, 27, 9, 0)]).toEqual(['today', 'yesterday', 'yesterday', '25 December', '22 November 2025', 'today']);
  setLangResolver(() => 'ru');
  expect([at(2026, 11, 27, 0, 5), at(2026, 11, 26, 0, 1), at(2026, 11, 12, 9, 0)]).toEqual(['сегодня', 'вчера', '12 декабря']);
});

it('the agent is named as it calls itself, and nobody is invented', () => {
  expect([callerWords(caller(true)), callerWords(caller(true, null))]).toEqual(['Claude Code is connected', 'The agent is connected']);
  setLangResolver(() => 'ru');
  expect([callerWords(caller(true, 'codex-mcp-client 0.60')), callerWords(caller(true, null))]).toEqual(['Codex на связи', 'Агент на связи']);
  expect(firstWords()).toMatch(/первую задачу/);
});

it('says who has the settings and who was left out, when not everybody has them', () => {
  expect(everyAgent()).toBe('Claude Code, Codex, Cursor and opencode');
  const told = (...agents: string[]) => toldWords({ told: agents, caller: null });
  expect(told('claude', 'codex', 'cursor', 'opencode')).toEqual({ title: 'The settings are in place', without: null });
  expect(told('cursor', 'codex', 'opencode')).toEqual({ title: 'The settings are in place: Codex, Cursor and opencode', without: expect.stringMatching(/^Without Claude Code\. /) });
  setLangResolver(() => 'ru');
  expect(told('codex')).toEqual({ title: 'Настройки добавлены: Codex', without: expect.stringMatching(/^Без Claude Code, Cursor и opencode\. /) });
});
it('an agent that is here has its settings, wherever they are, and a folder without any is not said to have them', () => {
  expect(toldWords({ told: ['codex', 'cursor', 'opencode'], caller: caller(true) })).toEqual({ title: 'The settings are in place', without: null });
  expect(toldWords({ told: ['codex'], caller: caller(true, null) }).title).toBe('The settings are in place: Codex');
  expect(toldWords({ told: [], caller: caller(true) })).toEqual({ title: 'An agent has come without the command', without: expect.stringMatching(/^There are no settings in this folder/) });
});

describe('the command for another terminal', () => {
  it('a name is in quotes only when it has to be, and a path of Windows goes with a slash', () => {
    expect(['shop', 'my-shop_2.0', 'магазин', 'D:\\work\\shop', 'D:\\my work'].map((n) => typed(n, true))).toEqual(['shop', 'my-shop_2.0', 'магазин', 'D:/work/shop', '"D:/my work"']);
    expect(['my shop', 'a&b', '(old)', "it's"].map((n) => typed(n, true))).toEqual(['"my shop"', '"a&b"', '"(old)"', '"it\'s"']);
    expect(['my shop', 'a&b', "it's", 'a\\b', '$HOME'].map((n) => typed(n, false))).toEqual(["'my shop'", "'a&b'", "'it'\\''s'", "'a\\b'", "'$HOME'"]);
  });
  it('what a terminal of Windows would read in its own way does not stand in the name of a project', () => {
    expect(['cash$flow', '100% shop', 'os-%OS%', 'wow!', 'a`b', 'a^b', 'a\u201cb\u201d', '-dash', "it's", 'a&b'].map((n) => typedName(n, true))).toEqual(['"cash?flow"', '"100? shop"', '"os-?OS?"', '"wow?"', '"a?b"', '"a?b"', '"a?b?"', '"?dash"', '"it\'s"', '"a&b"']);
    expect(typedName('cash$flow', false)).toBe("'cash$flow'");
    // A $ with nothing after it is only a $. On the network there is no list of what is shared, so there it could not be looked for.
    expect(['cash$', '\\\\nas\\work$\\new$shop', '$$'].map((n) => typedName(n, true))).toEqual(['"cash$"', '"//nas/work$/new?shop"', '"?$"']);
  });
  it('a clone names its own folder, and the folder with the projects only when that is not the one next to it', () => {
    const dir = join(place, 'board');
    expect(fromClone(dir, place)).toMatchObject({ connect: `npm --prefix ${typed(dir)} run connect -- {project}`, elsewhere: null, code: dir });
    expect([fromClone(dir, place).root?.(), fromClone(dir, join(place, 'work')).root?.()]).toEqual([null, join(place, 'work')]);
  });
  it('a package has no folder of its own', () => {
    expect(fromPackage('npx board', () => null)).toMatchObject({ connect: 'npx board connect {project}' });
    expect(fromPackage('npx board', () => null).elsewhere).toMatch(/^npx board \S+$/);
    expect(fromPackage('npx board', () => null).code).toBeUndefined();
  });
});

describe('who has called', () => {
  const HOUR = 3_600_000;
  it('is known for an hour, by the last call; using the board is more than finding it', () => {
    let now = 1_000_000;
    const callers = new Callers(() => now);
    expect(callers.of('shop')).toBeNull();
    callers.note('shop', 'claude-code', false);
    expect(callers.of('shop')).toEqual({ name: 'claude-code', at: new Date(now).toISOString(), asked: false });
    now += 60_000;
    callers.note('shop', null, true); // It does not say its name with every call.
    expect(callers.of('shop')).toEqual({ name: 'claude-code', at: new Date(now).toISOString(), asked: true });
    now += HOUR - 1;
    callers.note('shop', 'codex', false);
    expect(callers.of('shop')).toMatchObject({ name: 'codex', asked: true });
    now += 1;
    expect(callers.of('shop')).toMatchObject({ name: 'codex', asked: false });
    now += HOUR;
    expect(callers.of('shop')).toBeNull();
    expect(callers.of('billing')).toBeNull();
  });
});

describe('the folders and the settings in them', () => {
  const PORT = 7855;
  const dir = join(place, 'clone');
  let root: string;
  let store: Store;
  let n = 0;
  const at = (...path: string[]) => join(root, ...path);
  const git = (project: string, ...args: string[]) => execFileSync('git', args, { cwd: at(project), encoding: 'utf8' });
  const old = (path: string, day: number) => utimesSync(path, new Date(2026, 10, day), new Date(2026, 10, day));
  /** What the page says about this project, after the command of the page was run in a terminal. */
  const run = (project: string, more: string[] = [], port = PORT) =>
    new Promise<string>((done, fail) => {
      const args = ['--root', root, '--write', '--port', String(port), ...more];
      const env: NodeJS.ProcessEnv = { ...process.env, KANBAN_ARCHIVE: at('.archive') };
      delete env.KANBAN_PROJECTS_ROOT;
      execFile(process.execPath, [resolve(__dirname, '../scripts/connect.mjs'), project, ...args], { env }, (e, out, err) => (e ? fail(new Error(out + err)) : done(out)));
    });
  const seen = (project: string, port = PORT) => firstSteps(store, new Callers(), project, port);
  /** Every file under the project, but not what git keeps for itself. */
  const files = (project: string) =>
    readdirSync(at(project), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(at(project).length + 1).replaceAll('\\', '/'))
      .filter((f) => !f.startsWith('.git/') && f !== 'README.md');

  beforeEach(() => {
    root = join(place, `root-${(n += 1)}`);
    mkdirSync(root);
    store = new Store(root, new BoardDb(join(root, '.data', 'board.db')));
  });

  it('fresh work first: the time of git, when the folder itself has not been touched', () => {
    for (const name of ['idle', 'plain', 'busy']) mkdirSync(at(name));
    mkdirSync(at('busy', '.git', 'logs'), { recursive: true });
    writeFileSync(at('busy', '.git', 'HEAD'), 'ref: refs/heads/main');
    writeFileSync(at('busy', '.git', 'logs', 'HEAD'), '');
    old(at('busy', '.git', 'HEAD'), 2);
    old(at('busy', '.git', 'logs', 'HEAD'), 20);
    for (const [name, day] of [['idle', 5], ['plain', 10], ['busy', 1]] as const) old(at(name), day);
    writeFileSync(at('notes.txt'), 'not a folder');
    const folders = foldersOf(store, fromClone(dir, root), 7771);
    expect(folders.map((f) => [f.name, f.git, new Date(f.changed).getDate()])).toEqual([['busy', true, 20], ['plain', false, 10], ['idle', false, 5]]);
    expect(folders[0]!.connect).toBe(`${fromClone(dir, root).connect.replace('{project}', 'busy')} --root ${typed(root)} --write`);
  });
  it('the folder with the projects is named while the command would not find it by itself', () => {
    mkdirSync(at('shop'));
    let other = false;
    const started = fromPackage('npx board', () => (other ? root : null));
    const command = () => foldersOf(store, started, 7771)[0]!.connect;
    expect(command()).toBe('npx board connect shop --write');
    other = true; // Another board was started since, on another folder.
    expect(command()).toBe(`npx board connect shop --root ${typed(root)} --write`);
  });
  it('the code of the board is known among the projects', () => {
    for (const name of ['board', 'shop']) mkdirSync(at(name));
    expect(foldersOf(store, fromClone(at('board'), root), 7771).map((f) => [f.name, f.itself]).sort()).toEqual([['board', true], ['shop', false]]);
    expect(foldersOf(store, fromPackage('npx board', () => null), 7771).some((f) => f.itself)).toBe(false);
  });
  it('a board somebody has worked on is no first start: with dates only, without a card by now, or on a branch without its file', () => {
    for (const name of ['new', 'dates', 'branch', 'refused', 'emptied']) mkdirSync(at(name, 'board'), { recursive: true });
    const begun = () => [store.tenants().filter((x) => x.begun).map((x) => x.name), ['branch', 'dates', 'emptied', 'new', 'refused'].filter((name) => seen(name).begun)];
    expect(begun()).toEqual([[], []]);
    // Somebody else's clone: the cards are gone, and the log never comes with git.
    writeFileSync(at('emptied', 'board', 'tasks.json'), JSON.stringify({ ...emptyBoard(), version: 3, next_number: 2 }));
    store.mutate('dates', undefined, (b) => changeTimeline(b, { do: 'add', title: 'First sale', due: '2027-01-15' }, '2026-12-28T10:00:00+05:00', HUMAN_GATE));
    const line = (refused: string | null): ActivityFacts => ({ at: '2026-12-28T10:00:00+05:00', actor: 'agent', agent: null, action: 'create', card: null, from: null, to: null, fields: [], refused, board_version: null });
    appendActivity(at('branch'), line('no_title'), line(null));
    appendActivity(at('refused'), line('no_title'));
    expect(begun()).toEqual([['branch', 'dates', 'emptied'], ['branch', 'dates', 'emptied']]);
    expect(store.tenants().find((x) => x.name === 'branch')).toEqual({ name: 'branch', has_board: false, cards: 0, begun: true, broken: false });
    // A log that is no file says nothing, and the project can be opened.
    mkdirSync(at('new', 'board', 'activity.jsonl'));
    expect(store.tenants().find((x) => x.name === 'new')).toMatchObject({ begun: false, broken: false });
  });
  it('a project in a folder of a larger repository can keep the settings out of git too', () => {
    mkdirSync(at('shop'));
    expect(seen('shop').git).toBe(false);
    mkdirSync(at('.git'));
    expect(seen('shop').git).toBe(true);
    expect(foldersOf(store, fromClone(dir, root), 7771).map((f) => [f.name, f.git])).toEqual([['shop', false]]);
  });
  it('the command has the language of the page and a port that is not the usual one; a strange name does not break it', () => {
    mkdirSync(at("$& my 'shop'"));
    setLangResolver(() => 'ru');
    expect(foldersOf(store, { connect: 'npx board connect {project}', elsewhere: null }, PORT)[0]!.connect).toBe(`npx board connect ${typedName("$& my 'shop'")} --lang ru --write --port ${PORT}`);
  });
  it.runIf(process.platform === 'win32')('the sign that stands for others means one folder or none', { timeout: SLOW }, async () => {
    for (const name of ['cash', 'cash$flow', '100% shop', 'plain']) mkdirSync(at(name));
    const got = () => readdirSync(root).filter((name) => existsSync(at(name, '.mcp.json')));
    await run('cash?flow');
    expect(got()).toEqual(['cash$flow']);
    expect(readFileSync(at('cash$flow', '.mcp.json'), 'utf8')).toContain('/mcp/cash%24flow"');
    await run('100? shop');
    expect(got()).toEqual(['100% shop', 'cash$flow']);
    mkdirSync(at('cash%flow'));
    // It is one of the signs that the page has put it for, and not any other: a folder that was renamed since is not another one with a name like it.
    mkdirSync(at('100 0'));
    mkdirSync(at('cash-back'));
    for (const [name, says] of [['cash?flow', /may be "cash\$flow" or "cash%flow"/], ['cas?', /There is no project "cas\?"/], ['cash?back', /There is no project/], ['100?0', /There is no project/], ['c.sh?flow', /There is no project/], ['(?', /There is no project/]] as const) {
      await expect(run(name)).rejects.toThrow(says);
    }
    expect(got()).toEqual(['100% shop', 'cash$flow']);
    mkdirSync(at('-dash'));
    await run('?dash');
    expect(got()).toEqual(['-dash', '100% shop', 'cash$flow']);
  });
  it.runIf(process.platform === 'win32')('it may stand in the path of the folder with the projects too, and leads to no neighbour', { timeout: SLOW }, async () => {
    for (const path of [['work$new', 'shop'], ['work', 'shop'], ['workshop', 'shop']]) mkdirSync(at(...path), { recursive: true });
    const there = new Store(at('work$new'), new BoardDb(join(root, '.data', 'there.db')));
    const { connect } = foldersOf(there, fromPackage('npx board', () => at('work$new')), PORT)[0]!;
    expect(connect).toBe(`npx board connect shop --root ${typedName(at('work$new'))} --write --port ${PORT}`);
    await run('shop', ['--root', typedName(at('work$new')).replaceAll('"', '')]);
    expect(['work$new', 'work', 'workshop'].filter((name) => existsSync(at(name, 'shop', '.mcp.json')))).toEqual(['work$new']);
    mkdirSync(at('work%new'));
    await expect(run('shop', ['--root', typedName(at('work$new')).replaceAll('"', '')])).rejects.toThrow(/may be "work\$new" or "work%new"/);
  });

  it('the command is seen to have been run, by every agent and for this port only', { timeout: SLOW }, async () => {
    for (const name of ['shop', 'мой магазин', '100% shop']) {
      mkdirSync(at(name));
      expect(seen(name)).toEqual({ begun: false, made: 0, told: [], mine: false, claude_md: false, git: false, caller: null });
      await run(name);
      expect(seen(name).told, name).toEqual(['claude', 'codex', 'cursor', 'opencode']);
      expect(seen(name, 7771).told, name).toEqual([]);
    }
    await run('shop', ['--for', 'codex'], 7771);
    expect(seen('shop', 7771).told).toEqual(['codex']);
    // By hand people write localhost.
    writeFileSync(at('shop', '.mcp.json'), `{"mcpServers": {"kanban": {"type": "http", "url": "http://localhost:${PORT}/mcp/shop"}}}`);
    expect(seen('shop').told).toContain('claude');
    // A line that somebody has put aside is no setting.
    writeFileSync(at('shop', '.mcp.json'), `{"mcpServers": {"kanban": {\n  // "url": "http://localhost:${PORT}/mcp/shop"\n}}}`);
    writeFileSync(at('shop', '.codex', 'config.toml'), `[mcp_servers.kanban]\n# url = "http://127.0.0.1:${PORT}/mcp/shop"\n`);
    expect(seen('shop').told).toEqual(['cursor', 'opencode']);
  });

  it('the settings of one person are known as such: the command that is shown again keeps them out of git', { timeout: SLOW }, async () => {
    const commit = (project: string) => git(project, '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'one');
    for (const name of ['shop', 'shop-2']) {
      mkdirSync(at(name));
      git(name, 'init', '-q');
      commit(name);
    }
    expect(seen('shop').mine).toBe(false);
    await run('shop', ['--local']);
    await run('shop-2');
    expect(['shop', 'shop-2'].map((name) => seen(name).mine)).toEqual([true, false]);
    await run('shop');
    expect(seen('shop').mine).toBe(false);
    // A second tree of the same repository keeps the list with the first.
    git('shop', 'worktree', 'add', '-q', at('tree'));
    await run('tree', ['--local']);
    expect(['tree', 'shop'].map((name) => seen(name).mine)).toEqual([true, false]);
    // A folder of a larger repository.
    mkdirSync(at('shop-2', 'inner', 'part'), { recursive: true });
    const inner = new Store(at('shop-2', 'inner'), new BoardDb(join(root, '.data', 'inner.db')));
    await run('part', ['--root', at('shop-2', 'inner'), '--local']);
    expect(firstSteps(inner, new Callers(), 'part', PORT)).toMatchObject({ mine: true, git: true });
    expect(seen('shop-2').mine).toBe(false);
  });

  it.each<[string, { claude: boolean; git: boolean; local: boolean }]>([
    ['a project with git', { claude: false, git: true, local: false }],
    ['one with a CLAUDE.md', { claude: true, git: true, local: false }],
    ['one without git', { claude: true, git: false, local: false }],
    ['only for me', { claude: false, git: true, local: true }],
    ['only for me, with a CLAUDE.md', { claude: true, git: true, local: true }],
  ])('the page names the files that the command changes: %s', { timeout: SLOW }, async (_, { claude, git: inGit, local }) => {
    mkdirSync(at('shop'));
    writeFileSync(at('shop', 'README.md'), '# Shop\n');
    if (claude) writeFileSync(at('shop', 'CLAUDE.md'), '# Rules\n');
    if (inGit) {
      git('shop', 'init', '-q');
      git('shop', '-c', 'user.name=x', '-c', 'user.email=x@x', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'one');
    }
    const [before, promised] = [files('shop'), filesOf(seen('shop'), local).map(([file]) => file)];
    const text = (file: string) => (existsSync(at('shop', file)) ? readFileSync(at('shop', file), 'utf8') : null);
    const was = new Map([...before, ...promised, '.git/info/exclude'].map((f) => [f, text(f)]));
    await run('shop', local ? ['--local'] : []);
    const changed = [...new Set([...before, ...files('shop'), '.git/info/exclude'])].filter((f) => text(f) !== (was.get(f) ?? null));
    expect(changed.sort()).toEqual([...promised].sort());
    if (local) expect(git('shop', 'status', '--short').trim().split('\n').map((x) => x.slice(3)).sort()).toEqual([...(claude ? ['CLAUDE.md'] : []), 'README.md']);
  });
});

describe('over the network', () => {
  const root = join(place, 'served');
  const { sessions, token } = signedIn();
  let server: Server;
  let port: number;
  const started = fromPackage('npx board', () => null);
  const ask = (path: string) => http(port, 'GET', path, undefined, asHuman(port, token));
  const agent = (method: string, params: object, session?: string) =>
    http(port, 'POST', '/mcp/shop', { jsonrpc: '2.0', id: 1, method, params }, { Accept: 'application/json, text/event-stream', ...(session ? { 'Mcp-Session-Id': session } : {}) });

  beforeAll(async () => {
    for (const name of ['shop', 'blog']) mkdirSync(join(root, name), { recursive: true });
    const store = new Store(root, new BoardDb(join(root, '.data', 'board.db')));
    server = createServer(createApiHandler(store, { sessions, started, projectList: join(place, 'projects.json') }));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => server.close());

  it('the page is told the folders with their commands, for the port it was opened on', async () => {
    const { status, data } = await ask('/api/folders');
    expect(status).toBe(200);
    expect(data.elsewhere).toBe(started.elsewhere);
    expect(data.folders.map((f: Folder) => [f.name, f.connect]).sort()).toEqual([['blog', `npx board connect blog --write --port ${port}`], ['shop', `npx board connect shop --write --port ${port}`]]);
  });
  it('it sees the agent come, use the board and make the first card; after that the board has begun', async () => {
    const steps = async () => (await ask('/api/tenants/shop/first-steps')).data.first_steps as FirstSteps;
    const begun = async () => (await ask('/api/tenants')).data.tenants.map((x: { name: string; begun: boolean }) => [x.name, x.begun]);
    expect(await steps()).toEqual(facts({ git: (await steps()).git }));
    // Whoever was refused at the door has not come.
    for (const params of [{}, { _meta: { 'io.modelcontextprotocol/protocolVersion': '1999-01-01' } }]) await agent('no/such', params);
    expect((await steps()).caller).toBeNull();
    expect(await begun()).toEqual([['blog', false], ['shop', false]]);
    const hello = await agent('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2.1' } });
    const session = hello.headers['mcp-session-id'] as string;
    expect((await steps()).caller).toMatchObject({ name: 'claude-code 2.1', asked: false });
    await agent('tools/list', {}, session);
    expect((await steps()).caller).toMatchObject({ name: 'claude-code 2.1', asked: false });
    await agent('tools/call', { name: 'start', arguments: {} }, session);
    expect(await steps()).toMatchObject({ begun: false, caller: { name: 'claude-code 2.1', asked: true } });
    await agent('tools/call', { name: 'create_card', arguments: { title: 'The first' } }, session);
    expect(await steps()).toMatchObject({ begun: true, made: 1 });
    expect(await begun()).toEqual([['blog', false], ['shop', true]]);
    expect((await ask('/api/tenants/blog/first-steps')).data.first_steps.caller).toBeNull();
  });
  it('a card that is gone does not bring the first steps back', async () => {
    const { data } = await ask('/api/tenants/shop/board');
    await http(port, 'POST', '/api/tenants/shop/cards/K-001/shelve', { base_version: data.board.version, shelf: 'trash', reason: 'A trial' }, asHuman(port, token));
    expect((await ask('/api/tenants/shop/board')).data.board.cards).toHaveLength(0);
    expect((await ask('/api/tenants/shop/first-steps')).data.first_steps).toMatchObject({ begun: true, made: 1 });
    expect((await ask('/api/tenants')).data.tenants.find((x: { name: string }) => x.name === 'shop')).toMatchObject({ cards: 0, begun: true });
  });
  it('a folder that is not there has no steps', async () => {
    expect((await ask('/api/tenants/nothing/first-steps')).status).toBe(404);
  });
});
