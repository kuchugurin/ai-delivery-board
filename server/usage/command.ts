// `costs`: this computer tells a board on a server what the work of its agents costs (send.ts).
import { existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { parseArgs } from 'node:util';
import { formatTokens, harnessTitle } from '../../src/domain/economics.ts';
import { home } from '../home.ts';
import { writeJson } from '../write-json.ts';
import { everyHour, notAnyMore } from './schedule.ts';
import { connect, forget, gather, leave, movedOf, projectsOf, send, SendProblem, serverOf } from './send.ts';
import type { Link, SentSession } from './send.ts';
import { defaultSources } from './sources.ts';

const FILES = { link: () => home('config', 'costs.json'), sent: () => home('.cache', 'costs-sent.json'), logs: () => home('.cache', 'costs-scan.json') };

export const COSTS_HELP = (run: string): string => `Usage: ${run} costs [address code] [options]

  costs <address> <code>   connect this computer to your board on a server; the page "Costs" there gives the whole command.
                           Sends the numbers and repeats it every hour
  costs                    send now what has changed
  costs --dry              show what would be sent, and send nothing
  costs --stop             do not send any more, and forget the server

  --once                   when connecting: do not repeat it every hour
  --moved <folder>         the cards of the local board of this folder were brought to the server with their numbers:
                           what was spent on them goes too. If the project has another name there: --moved <folder>=<project>

What goes out: which card, which model, how many tokens, in which hour, and the name of this computer. The logs stay here.`;

/** The file is written by this program only; the key in it can add numbers and nothing else. */
function linked(): Link | null {
  if (!existsSync(FILES.link())) return null;
  return JSON.parse(readFileSync(FILES.link(), 'utf8')) as Link;
}

function table(sessions: readonly SentSession[]): string {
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
  return [...rows].map(([project, r]) => `  ${project}: sessions ${r.sessions.size}, cards ${r.cards.size}, tokens ${formatTokens(r.tokens)}`).join('\n') || '  Nothing yet: no agent on this computer has worked on cards of that server.';
}

export async function costs(argv: readonly string[], run: string): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv], allowPositionals: true,
    options: { once: { type: 'boolean' }, dry: { type: 'boolean' }, stop: { type: 'boolean' }, moved: { type: 'string', multiple: true }, home: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help || positionals.length === 1 || positionals.length > 2) return console.log(COSTS_HELP(run));
  if (values.home) process.env.KANBAN_HOME = values.home; // the program that repeats itself does not have the settings of the terminal it was started from
  let link = linked();
  if (values.stop) {
    notAnyMore();
    if (link) await leave(link).catch((e: unknown) => console.warn(`${(e as Error).message} You can also end it on the page "Costs".`));
    forget([FILES.link(), FILES.sent(), FILES.logs()]);
    return console.log('This computer sends nothing any more.');
  }
  const [address, code] = positionals;
  if (address !== undefined && code !== undefined) {
    const server = serverOf(address);
    const made = await connect(server, code, hostname());
    link = { server, organisation: made.organisation, key: made.key, moved: {} };
    forget([FILES.sent()]); // another key may mean another database: everything goes once more
    writeJson(FILES.link(), link, 0o600);
    console.log(`Connected: ${made.organisation}, ${server}`);
  }
  if (!link) throw new SendProblem(`This computer is not connected to a server.\n\n${COSTS_HELP(run)}`);
  const projects = await projectsOf(link);
  if (values.moved?.length) {
    link = { ...link, moved: { ...link.moved, ...Object.fromEntries(values.moved.map((x) => movedOf(x, projects))) } };
    if (!values.dry) writeJson(FILES.link(), link, 0o600);
  }
  const { sessions, reports, unclear } = await gather({ sources: defaultSources(), cachePath: FILES.logs(), projects, moved: link.moved });
  for (const r of reports) if (r.error) console.warn(`${harnessTitle(r.harness)}: not everything was read: ${r.error}`);
  for (const name of unclear) console.warn(`Two projects are both called "${name}" by agents. Their costs are not sent.`);
  console.log(table(sessions));
  if (values.dry) return console.log('Nothing was sent.');
  const { sent } = await send(link, sessions, FILES.sent(), (path, data) => writeJson(path, data));
  console.log(sent === 0 ? 'Nothing new.' : `Sent sessions: ${sent}.`);
  if (code !== undefined && !values.once) console.log(everyHour() ?? `From now on it is sent every hour. To stop: ${run} costs --stop`);
}
