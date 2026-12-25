// `costs`: this computer tells a board on a server what the work of its agents costs (send.ts), or what went through a gateway (gateway.ts).
import { existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { formatTokens, formatUsdShort, harnessTitle } from '../../src/domain/economics.ts';
import { home } from '../home.ts';
import { writeJson } from '../write-json.ts';
import { firstHour, gatewayAt, placeAll, readGateway, tryGateway } from './gateway.ts';
import type { GatewayLink } from './gateway.ts';
import { everyHour, notAnyMore, renew } from './schedule.ts';
import { connect, forget, gather, leave, movedOf, placesOf, projectsOf, send, SendProblem, serverOf } from './send.ts';
import type { Link, OutsideFolder, SentSession } from './send.ts';
import { defaultSources } from './sources.ts';

const FILES = { link: () => home('config', 'costs.json'), sent: () => home('.cache', 'costs-sent.json'), logs: () => home('.cache', 'costs-scan.json') };
const GATEWAY = { link: () => home('config', 'gateway.json'), sent: () => home('.cache', 'gateway-sent.json'), logs: () => home('.cache', 'gateway-read.json') };
/** How the codes for a gateway begin (src/costs.ts of the server). */
const FOR_GATEWAY = 'omo_g_';

export const COSTS_HELP = (run: string): string => `Usage: ${run} costs [address code] [options]

  costs <address> <code>   connect this computer to your board on a server; the page "Costs" there gives the whole command.
                           Sends the numbers and repeats it every hour
  costs                    send now what has changed
  costs --dry              show what would be sent, and send nothing
  costs --outside          show in which folders the work outside the projects was done. The list stays on this computer
  costs --stop             do not send any more, and forget the server

  --once                   when connecting: do not repeat it every hour
  --moved <folder>         a local board whose cards were brought to the server is found by itself, and what was spent on them
                           goes too. If it was not found, name its folder: --moved <folder>, or --moved <folder>=<project>

What goes out: which card, which model, how many tokens, in which hour, and the name of this computer. The logs stay here.

A gateway to the models, for the whole organisation:

  costs <address> <code> --litellm <address of LiteLLM>
                           the page "Costs" gives the code to an admin. The key of LiteLLM is asked for, or taken from
                           LITELLM_KEY: of a user with the role proxy_admin_viewer, allowed to call /spend/logs/v2
  --map <name>=<project>   what a team or a key of LiteLLM of this name spends belongs to this project. Not needed when
                           they are called the same. Can be repeated
  --rest <project>         the project for everything that fits nowhere

What goes out: the project, the model, the tokens, the cost, the hour, and the fingerprint of the address of the person.
Requests and answers are not read. The key of LiteLLM stays here.`;

/** The file is written by this program only; the key in it can add numbers and nothing else. */
const linked = <T>(path: string): T | null => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : null);

function table(sessions: readonly SentSession[], nothing: string): string {
  const rows = new Map<string, { sessions: Set<string>; cards: Set<string>; tokens: number }>();
  for (const s of sessions) {
    for (const h of s.hours) {
      const row = rows.get(h.project) ?? { sessions: new Set(), cards: new Set(), tokens: 0 };
      rows.set(h.project, row);
      row.sessions.add(s.key);
      if (h.card !== null) row.cards.add(h.card);
      row.tokens += h.tokens.reduce((a, b) => a + b, 0);
    }
  }
  const lost = sessions.flatMap((s) => s.unplaced).reduce((n, x) => n + x.tokens, 0);
  return [
    ...([...rows].map(([project, r]) => `  ${project}: sessions ${r.sessions.size}, cards ${r.cards.size}, tokens ${formatTokens(r.tokens)}`).join('\n') || `  ${nothing}`).split('\n'),
    ...(lost > 0 ? [`  Outside these projects: tokens ${formatTokens(lost)}. Only this number goes, by the day: no folder, no name, no model.`] : []),
  ].join('\n');
}

const FOLDERS = 30;
/** What the server does not know: the folders. */
function outsideTable(folders: readonly OutsideFolder[]): string {
  if (folders.length === 0) return 'All the work on this computer belongs to projects of the server.';
  const [shown, rest] = [folders.slice(0, FOLDERS), folders.slice(FOLDERS)];
  const width = Math.max(...shown.map((x) => x.folder.length));
  return [
    'Work outside the projects of the server, by the folder. This list stays on this computer.',
    ...shown.map((x) => `  ${(x.folder || '(the log does not say)').padEnd(width)}  tokens ${formatTokens(x.tokens)}, sessions ${x.sessions}, ${x.harnesses.map(harnessTitle).join(' and ')}, last ${x.last}`),
    ...(rest.length > 0 ? [`  and ${rest.length} more: tokens ${formatTokens(rest.reduce((n, x) => n + x.tokens, 0))}`] : []),
    'To see one of them on the board, make a project for it there and connect the agent of that folder to it.',
  ].join('\n');
}

/** A key is not a word for the command line: it would stay in its history. */
async function keyOfGateway(): Promise<string> {
  const given = process.env.LITELLM_KEY?.trim();
  if (given) return given;
  if (!process.stdin.isTTY) throw new SendProblem('There is no key of LiteLLM. Put it into LITELLM_KEY.');
  process.stdout.write('The key of LiteLLM (it is not shown while you type): ');
  const typed = createInterface({ input: process.stdin, output: new Writable({ write: (_chunk, _encoding, done) => done() }), terminal: true });
  try {
    return (await typed.question('')).trim();
  } finally {
    typed.close();
    process.stdout.write('\n');
  }
}

function pairs(raw: readonly string[]): Record<string, string> {
  return Object.fromEntries(raw.map((x) => {
    const at = x.lastIndexOf('=');
    if (at < 1 || at === x.length - 1) throw new SendProblem(`--map ${x} is not a name and a project: --map "<team or key>=<project>"`);
    return [x.slice(0, at).trim(), x.slice(at + 1).trim()];
  }));
}

async function sendComputer(link: Link, dry: boolean, folders = false): Promise<void> {
  const { projects, marks } = await placesOf(link);
  const { sessions, outside, reports, unclear, brought } = await gather({ sources: defaultSources(), cachePath: FILES.logs(), projects, marks, moved: link.moved });
  for (const r of reports) if (r.error) console.warn(`${harnessTitle(r.harness)}: not everything was read: ${r.error}`);
  if (folders) return console.log(outsideTable(outside));
  for (const name of unclear) console.warn(`Two projects are both called "${name}" by agents. Their costs are not sent.`);
  for (const x of brought) console.log(`${x.project}: this board used to be in ${x.folder}. The work done there counts too.`);
  console.log(table(sessions, 'Nothing yet: no agent on this computer has worked on cards of that server.'));
  if (dry) return console.log('Nothing was sent.');
  const { sent } = await send(link, sessions, FILES.sent(), (path, data) => writeJson(path, data));
  console.log(sent === 0 ? 'Nothing new.' : `Sent sessions: ${sent}.`);
}

async function sendGateway({ gateway, ...link }: GatewayLink, dry: boolean): Promise<void> {
  const { projects, teams = {} } = await placesOf(link);
  for (const name of [...Object.values(gateway.map), ...(gateway.rest === null ? [] : [gateway.rest])]) if (!projects.includes(name)) console.warn(`The board has no project "${name}".`);
  const portions = await readGateway(gateway, Date.now(), GATEWAY.logs(), (path, data) => writeJson(path, data, 0o600), (day) => process.stdout.isTTY && process.stdout.write(`\rReading ${day}`));
  if (process.stdout.isTTY) process.stdout.write('\r');
  const { sessions, homeless } = placeAll(portions, gateway, projects, teams);
  console.log(`LiteLLM, ${gateway.address}\n${table(sessions, 'Nothing yet that belongs to a project of the board.')}`);
  if (homeless.size > 0) {
    const list = [...homeless].sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 10).map(([name, x]) => `  ${name || '(a key without a name)'}: tokens ${formatTokens(x.tokens)}, ${formatUsdShort(x.cost_usd)}`);
    console.log(`It is not known which project this is, so only the number of tokens goes, without the name:\n${list.join('\n')}\n  Say it: costs --map "<name>=<project>", or costs --rest <project> for all of it.`);
  }
  if (dry) return console.log('Nothing was sent.');
  const { sent } = await send(link, sessions, GATEWAY.sent(), (path, data) => writeJson(path, data));
  console.log(sent === 0 ? 'Nothing new.' : `Sent sessions: ${sent}.`);
}

export async function costs(argv: readonly string[], run: string): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv], allowPositionals: true,
    options: {
      once: { type: 'boolean' }, dry: { type: 'boolean' }, stop: { type: 'boolean' }, outside: { type: 'boolean' }, moved: { type: 'string', multiple: true }, home: { type: 'string' }, help: { type: 'boolean' },
      litellm: { type: 'string' }, map: { type: 'string', multiple: true }, rest: { type: 'string' },
    },
  });
  if (values.help || positionals.length === 1 || positionals.length > 2) return console.log(COSTS_HELP(run));
  if (values.home) process.env.KANBAN_HOME = values.home; // the program that repeats itself does not have the settings of the terminal it was started from
  let link = linked<Link>(FILES.link());
  let gateway = linked<GatewayLink>(GATEWAY.link());
  if (values.stop) {
    notAnyMore();
    for (const x of [link, gateway]) if (x) await leave(x).catch((e: unknown) => console.warn(`${(e as Error).message} You can also end it on the page "Costs".`));
    forget([FILES, GATEWAY].flatMap((f) => [f.link(), f.sent(), f.logs()]));
    return console.log('This computer sends nothing any more.');
  }
  const [address, code] = positionals;
  if (address !== undefined && code !== undefined) {
    const server = serverOf(address);
    if (values.litellm !== undefined) {
      if (!code.startsWith(FOR_GATEWAY)) throw new SendProblem('This code is for a computer. On the page "Costs" an admin takes another one: "Connect LiteLLM".');
      const now = Date.now();
      const at = { address: gatewayAt(values.litellm), token: await keyOfGateway() };
      await tryGateway(at, now); // before the code is used up
      const made = await connect(server, code, `LiteLLM, ${hostname()}`);
      // A new key for what was connected before: what was said about the names stays said.
      const same = gateway?.server === server && gateway.gateway.address === at.address ? gateway.gateway : null;
      gateway = { server, organisation: made.organisation, key: made.key, gateway: { ...at, since: same?.since ?? firstHour(now), map: same?.map ?? {}, rest: same?.rest ?? null } };
      forget([GATEWAY.sent(), GATEWAY.logs()]);
    } else {
      if (code.startsWith(FOR_GATEWAY)) throw new SendProblem('This code is for a gateway: add --litellm <address of LiteLLM>.');
      const made = await connect(server, code, hostname());
      link = { server, organisation: made.organisation, key: made.key, moved: link?.server === server ? link.moved : {} };
      forget([FILES.sent()]); // another key may mean another database: everything goes once more
      writeJson(FILES.link(), link, 0o600);
    }
    console.log(`Connected: ${(values.litellm === undefined ? link : gateway)?.organisation}, ${server}`);
  }
  if (!link && !gateway) throw new SendProblem(`This computer is not connected to a server.\n\n${COSTS_HELP(run)}`);
  if (values.moved?.length) {
    if (!link) throw new SendProblem('--moved is for a computer with a local board, and this one is not connected.');
    const projects = await projectsOf(link);
    link = { ...link, moved: { ...link.moved, ...Object.fromEntries(values.moved.map((x) => movedOf(x, projects))) } };
    if (!values.dry) writeJson(FILES.link(), link, 0o600);
  }
  if (gateway) {
    gateway = { ...gateway, gateway: { ...gateway.gateway, map: { ...gateway.gateway.map, ...pairs(values.map ?? []) }, rest: values.rest ?? gateway.gateway.rest } };
    if (!values.dry || code !== undefined) writeJson(GATEWAY.link(), gateway, 0o600);
  } else if (values.map || values.rest !== undefined) throw new SendProblem('--map and --rest are for a gateway, and none is connected.');

  if (values.outside) {
    if (!link) throw new SendProblem('--outside is for a computer with agents, and this one is not connected.');
    return sendComputer(link, true, true);
  }

  // One that does not answer does not keep the other waiting for its hour.
  const troubles: unknown[] = [];
  const dry = values.dry === true;
  for (const go of [link && (() => sendComputer(link as Link, dry)), gateway && (() => sendGateway(gateway as GatewayLink, dry))]) if (go) await go().catch((e: unknown) => troubles.push(e));
  if (code !== undefined && !values.once) console.log(everyHour() ?? `From now on it is sent every hour. To stop: ${run} costs --stop`);
  else if (!dry && renew()) console.log('The program that sends every hour is of this version now.');
  if (troubles.length > 1) console.error((troubles[0] as Error).message);
  if (troubles.length > 0) throw troubles.at(-1);
}
