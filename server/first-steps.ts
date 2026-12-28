// What the page needs to lead a person from an empty board to the first card: the folders, the command that connects an agent, which agents have been told
// about the board, and who has called it since. Nothing is changed here: a project is changed by the command, and the person runs it.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { lang } from '../src/i18n/index.ts';
import type { Store } from './store.ts';

/** Stands in a command where the name of the project comes. */
const PROJECT = '{project}';
export const DEFAULT_PORT = 7771;

/** How this board is started, for the commands that the person is to run in another terminal. */
export interface Started {
  /** Connects the agents of a project, from any folder. `{project}` is its name. */
  readonly connect: string;
  /** The folder with the projects, when the command would not find it by itself. Asked each time: another board may have been started since. */
  readonly root?: () => string | null;
  /** Starts the board on the projects of another folder; `null`: that is not said in a command. */
  readonly elsewhere: string | null;
  /** The folder with the code of this board. It may lie among the projects. */
  readonly code?: string;
}

export interface Folder {
  readonly name: string;
  /** The command that connects its agents. */
  readonly connect: string;
  readonly git: boolean;
  /** The last sign of work in it: a commit, a branch, a new file. */
  readonly changed: string;
  /** It is the code of this board. */
  readonly itself: boolean;
}

export interface Caller {
  /** `null`: it did not say. */
  readonly name: string | null;
  readonly at: string;
  /** It has used the board, and not only found it. */
  readonly asked: boolean;
}

export interface FirstSteps {
  /** Somebody has worked on this board already (store.ts). */
  readonly begun: boolean;
  /** How many cards have ever been made on it. */
  readonly made: number;
  /** The agents in whose settings this board is. */
  readonly told: readonly string[];
  /** These settings are for one person: the command has hidden them from git. */
  readonly mine: boolean;
  /** The text for the agents goes into this file too. */
  readonly claude_md: boolean;
  /** In a repository, its own or a larger one. */
  readonly git: boolean;
  readonly caller: Caller | null;
}

const isWindows = process.platform === 'win32';

/** As it is typed in a terminal: in quotes only when it has to be. On Windows a path goes with /, because Git Bash takes \ away. */
export function typed(name: string, windows = isWindows): string {
  const said = windows ? name.replaceAll('\\', '/') : name;
  if (/^[\p{L}\p{N}._/:-]+$/u.test(said)) return said;
  return windows ? `"${said}"` : `'${said.replaceAll("'", "'\\''")}'`;
}

/**
 * The name of a project in a command. On Windows one line has to be right in PowerShell, in cmd and in Git Bash, and each of them reads some signs in
 * its own way even between quotes: the command would go to another folder. A dash at the beginning makes the name an option. So there stands a ? for
 * them, which no name can have (scripts/connect.mjs). A $ with nothing after it is only a $, and in a path of the network nobody could look for it.
 */
export const typedName = (name: string, windows = isWindows): string => typed(windows ? name.replace(/\$(?=[^\\/])|[%!`^\u201c\u201d\u201e]|^-/g, '?') : name, windows);

/** A board from a clone: its commands work in its own folder, and npm can be told which one. */
export const fromClone = (dir: string, root: string): Started => ({
  connect: `npm --prefix ${typed(dir)} run connect -- ${PROJECT}`,
  root: () => (resolve(dir, '..') === root ? null : root),
  elsewhere: null,
  code: dir,
});

/** A board from the npm package. */
export const fromPackage = (run: string, root: () => string | null): Started => ({
  connect: `${run} connect ${PROJECT}`,
  root,
  elsewhere: `${run} ${isWindows ? 'D:/work' : '~/work'}`,
});

const timeOf = (path: string): number => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
};

/** Every folder of the root, those with fresh work first. */
export function foldersOf(store: Store, started: Started, port: number): Folder[] {
  const root = started.root?.() ?? null;
  const options = `${root === null ? '' : ` --root ${typedName(root)}`}${lang() === 'ru' ? ' --lang ru' : ''} --write${port === DEFAULT_PORT ? '' : ` --port ${port}`}`;
  return store
    .projectNames()
    .map((name) => {
      const at = (...path: string[]) => join(store.root, name, ...path);
      const git = existsSync(at('.git'));
      // git writes these at a commit, a switch of branches and an `add`. Of a folder itself the time says only that something came or went right in it.
      const time = Math.max(timeOf(at()), ...(git ? [['index'], ['HEAD'], ['logs', 'HEAD']].map((path) => timeOf(at('.git', ...path))) : []));
      return { name, connect: started.connect.replace(PROJECT, () => typedName(name)) + options, git, itself: started.code !== undefined && relative(started.code, at()) === '', time };
    })
    .sort((a, b) => b.time - a.time)
    .map(({ time, ...folder }) => ({ ...folder, changed: new Date(time).toISOString() }));
}

/** Where the command `connect` writes the address of the board (scripts/connect.mjs). */
const SETTINGS: Readonly<Record<string, string>> = { claude: '.mcp.json', codex: '.codex/config.toml', cursor: '.cursor/mcp.json', opencode: 'opencode.json' };

const textOf = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

/** Where git keeps what belongs to the repository this folder is in; `null`: it is in none. In a worktree and in a submodule `.git` is a file that says where. */
function gitOf(dir: string): string | null {
  const at = join(dir, '.git');
  if (!existsSync(at)) return dirname(dir) === dir ? null : gitOf(dirname(dir));
  const [, to] = /^gitdir: (.+)$/m.exec(textOf(at)) ?? [];
  if (to === undefined) return at;
  const own = resolve(dir, to.trim());
  return resolve(own, textOf(join(own, 'commondir')).trim());
}

/** The command has put its files into the private list of git, in a block with the name of the project (scripts/connect.mjs). */
function isMine(git: string | null, name: string): boolean {
  const list = git === null ? [] : textOf(join(git, 'info', 'exclude')).split(/\r?\n/);
  const block = list.slice(list.indexOf(`# kanban:start ${name}`) + 1, list.indexOf(`# kanban:end ${name}`));
  return list.includes(`# kanban:start ${name}`) && Object.values(SETTINGS).some((file) => block.some((x) => x.endsWith(`/${file}`)));
}

export function firstSteps(store: Store, callers: Callers, name: string, port: number): FirstSteps {
  const dir = store.projectDir(name);
  // With the port: the address of a board that ran here before leads an agent elsewhere.
  const addresses = ['127.0.0.1', 'localhost'].map((host) => `"http://${host}:${port}/mcp/${encodeURIComponent(name)}"`);
  const git = gitOf(dir);
  return {
    ...store.past(name),
    told: Object.keys(SETTINGS).filter((agent) =>
      // A line that is commented out is no setting.
      textOf(join(dir, SETTINGS[agent] as string)).split('\n').some((line) => !/^\s*(#|\/\/)/.test(line) && addresses.some((a) => line.includes(a))),
    ),
    mine: isMine(git, name),
    claude_md: existsSync(join(dir, 'CLAUDE.md')),
    git: git !== null,
    caller: callers.of(dir),
  };
}

/** Who has called the connector of a project last. In memory: it is about this hour. */
export class Callers {
  static readonly #HOUR = 60 * 60_000;
  readonly #last = new Map<string, { readonly name: string | null; readonly at: number; readonly asked: number | null }>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  note(dir: string, name: string | null, asked: boolean): void {
    const [now, was] = [this.#now(), this.#last.get(dir)];
    this.#last.set(dir, { name: name ?? was?.name ?? null, at: now, asked: asked ? now : (was?.asked ?? null) });
  }

  of(dir: string): Caller | null {
    const last = this.#last.get(dir);
    const fresh = (at: number | null | undefined): at is number => typeof at === 'number' && this.#now() - at < Callers.#HOUR;
    return last !== undefined && fresh(last.at) ? { name: last.name, at: new Date(last.at).toISOString(), asked: fresh(last.asked) } : null;
  }
}
