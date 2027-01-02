// The board from the npm package: `npx ai-delivery-board`. One process, no Vite, and no other packages to install.
//
// The package is replaced by every update, so nothing of the user lies in it: see `home`. The projects root is asked for once:
// the folder of the first start is remembered, and later the same board opens from any folder.

import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { LANGS } from '../src/i18n/index.ts';
import type { Lang } from '../src/i18n/index.ts';
import { demoFolder, langHere, makeDemo } from './demo.ts';
import { DEFAULT_PORT, fromPackage } from './first-steps.ts';
import { home, shipped } from './home.ts';
import { createPage } from './page.ts';
import { createBoard, version } from './start.ts';
import { costs } from './usage/command.ts';
import { SendProblem } from './usage/send.ts';
import { writeJson } from './write-json.ts';

const RUN = 'npx ai-delivery-board@latest';
const HELP = `Usage: ${RUN} [command] [options]

  demo                 a board with made-up cards; your projects are not touched
  [folder]             the board on your projects: the folder in which they lie. It is remembered, so name it once.
                       The first time without it: the folder you are in
  connect <project>    connect the agents of a project; shows what would change, and --write applies it
                       (connect --help has the rest)
  costs                for a board on a server: tells it what the agents on this computer cost, in numbers only
                       (costs --help has the rest)

  --port <n>           Default: 7771
  --lang <en|ru>       for the demo: the language of its cards. Default: the one of this computer
  --no-open            do not open the browser
  --version, --help

Settings, the sign-in, the database and its copies are kept in ${join('~', '.ai-delivery-board')}, or where KANBAN_HOME says.`;

/** Something the human can put right: said in one line, without a stack. */
export class Stop extends Error {}

const isFolder = (path: string) => existsSync(path) && statSync(path).isDirectory();

export interface RootChoice {
  /** The folder named in the command. */
  readonly given?: string | undefined;
  /** KANBAN_PROJECTS_ROOT. */
  readonly env?: string | undefined;
  /** What an earlier start has remembered. */
  readonly saved?: string | undefined;
  readonly cwd: string;
  readonly userHome: string;
}

/** Where the projects lie, and whether to remember it. */
export function projectsRoot({ given, env, saved, cwd, userHome }: RootChoice): { readonly root: string; readonly remember: boolean } {
  const named = given ?? env ?? saved;
  if (named !== undefined) {
    const root = resolve(cwd, named);
    if (!isFolder(root)) throw new Stop(`There is no folder ${root}. Name the folder where your projects are: ${RUN} <folder>`);
    return { root, remember: given !== undefined };
  }
  // Inside a project: the projects are its neighbours, as they are for a clone.
  const root = existsSync(join(cwd, '.git')) ? dirname(cwd) : cwd;
  // A new terminal opens in the home folder, and its folders are not projects.
  if (root === resolve(userHome) || root === parse(root).root) {
    throw new Stop(`The board lists the folders of one place as projects, and ${root} is hardly that place.\nName the folder where your projects are: ${RUN} <folder>`);
  }
  return { root, remember: true };
}

function savedRoot(file: string): string | undefined {
  if (!existsSync(file)) return undefined;
  try {
    const { projects_root: root } = JSON.parse(readFileSync(file, 'utf8')) as { projects_root?: unknown };
    if (typeof root === 'string') return root;
  } catch {
    // Said below in the same words: either way there is no folder in it.
  }
  throw new Stop(`${file} does not name the folder with your projects. Name it again: ${RUN} <folder>`);
}

/** No shell: the address goes to the program as it is. */
function openBrowser(url: string): void {
  const [program, ...args] = process.platform === 'win32' ? ['rundll32', 'url.dll,FileProtocolHandler', url] : process.platform === 'darwin' ? ['open', url] : ['xdg-open', url];
  execFile(program as string, args, () => undefined); // The address is in the terminal too.
}

/** The folder with the projects, when a command in another terminal would go to another one: it goes to the last that was remembered. */
function strayRoot(): string | null {
  const root = process.env.KANBAN_PROJECTS_ROOT as string;
  try {
    return savedRoot(settingsFile()) === root ? null : root;
  } catch {
    return root;
  }
}

function listen(port: number, open: boolean): void {
  const board = createBoard(undefined, fromPackage(RUN, strayRoot));
  const page = createPage(shipped('dist'));
  const server = createServer((req, res) => {
    try {
      board.handler(req, res, () => page(req, res));
    } catch {
      // An address that is not one, such as `//`. Any page in the browser can ask for it, and it must not stop the board.
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Bad request');
    }
  });
  server.once('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Perhaps the board already runs: http://localhost:${port}\nTo start one more: --port ${port + 1}` : e.message);
    process.exitCode = 1;
  });
  // Only this computer: the board has no access control between people.
  server.listen(port, '127.0.0.1', () => {
    board.announce(port);
    if (open) openBrowser(`http://localhost:${port}`);
  });
}

const settingsFile = () => home('config', 'board.json');

/** The folder with the projects goes into KANBAN_PROJECTS_ROOT. */
function chooseRoot(given?: string): void {
  const file = settingsFile();
  const env = process.env.KANBAN_PROJECTS_ROOT;
  const { root, remember } = projectsRoot({ given, env, saved: given === undefined && env === undefined ? savedRoot(file) : undefined, cwd: process.cwd(), userHome: homedir() });
  if (remember) writeJson(file, { projects_root: root });
  process.env.KANBAN_PROJECTS_ROOT = root;
}

async function run(argv: readonly string[]): Promise<void> {
  process.env.KANBAN_HOME ??= join(homedir(), '.ai-delivery-board');
  if (argv[0] === 'connect') {
    if (!argv.some((x) => x === '--help' || x === '--root' || x.startsWith('--root='))) chooseRoot();
    process.env.KANBAN_ARCHIVE ??= home('archive');
    process.env.KANBAN_CONNECT = `${RUN} connect`;
    process.argv.splice(2, 1);
    await import(/* @vite-ignore */ pathToFileURL(shipped('scripts/connect.mjs')).href);
    return;
  }
  if (argv[0] === 'costs') return costs(argv.slice(1), RUN);
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], allowPositionals: true, options: { port: { type: 'string', default: String(DEFAULT_PORT) }, lang: { type: 'string' }, 'no-open': { type: 'boolean' }, version: { type: 'boolean' }, help: { type: 'boolean' } } });
  } catch (e) {
    throw new Stop(`${(e as Error).message}\n\n${HELP}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(version());
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Stop('--port is a number from 1 to 65535.');
  if (positionals.length > 1) throw new Stop(HELP);
  const isDemo = positionals[0] === 'demo';
  if (values.lang !== undefined && !isDemo) throw new Stop(`--lang is for the demo: ${RUN} demo --lang ru. On your board the language is chosen on the page.`);
  if (values.lang !== undefined && !(LANGS as readonly string[]).includes(values.lang)) throw new Stop('--lang is en or ru.');
  if (isDemo) {
    const lang = (values.lang as Lang | undefined) ?? langHere();
    Object.assign(process.env, makeDemo(home(demoFolder(lang)), lang));
  } else chooseRoot(positionals[0]);
  listen(port, !values['no-open'] && process.stdout.isTTY);
}

export async function main(argv: readonly string[]): Promise<void> {
  try {
    await run(argv);
  } catch (e) {
    if (!(e instanceof Stop || e instanceof SendProblem || (e as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS'))) throw e;
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
