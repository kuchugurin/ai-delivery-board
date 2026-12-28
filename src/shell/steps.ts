// The way from an empty board to the first card, without its drawing (FirstSteps.tsx): which step waits for the person, which folders are offered, and the words.
import type { FirstSteps, Folder } from '../api/client';
import { agentTitle } from '../domain/agents';
import { count, locale, t } from '../i18n';

export type StepState = 'done' | 'waits' | 'later';

/** Somebody has run the command here, or an agent has come without it. */
export const isTold = (facts: Pick<FirstSteps, 'told' | 'caller'> | null): boolean => facts !== null && (facts.told.length > 0 || facts.caller !== null);

/**
 * Whether the steps have done their work and give way to the board. `since`: the person has asked for them from the board, when so many cards had ever
 * been made on it, so they wait for one more.
 */
export const isOver = (facts: Pick<FirstSteps, 'begun' | 'made'>, since: number | null): boolean => (since === null ? facts.begun : facts.made > since);

/**
 * "Only for me": as the person has left it for this folder (`ticks`), or as the command was run there before. What is ticked for one folder holds for the
 * others too. Where there is no git, there is nothing to keep out of it.
 */
export const isForMe = (ticks: ReadonlyMap<string, boolean>, folder: string, facts: Pick<FirstSteps, 'mine' | 'git'> | null): boolean =>
  facts?.git !== false && (ticks.get(folder) ?? ([...ticks.values()].includes(true) || facts?.mine === true));

/** The folder, the settings, the agent. One of them waits for the person; once the agent has looked at the board, none. */
export function statesOf(chosen: boolean, facts: Pick<FirstSteps, 'told' | 'caller'> | null): readonly [StepState, StepState, StepState] {
  if (!chosen) return ['waits', 'later', 'later'];
  if (!isTold(facts)) return ['done', 'waits', 'later'];
  return ['done', 'done', facts?.caller?.asked === true ? 'done' : 'waits'];
}

/** How many folders are seen at once. */
const MANY = 5;

/** Folders come with fresh work first. Those that have cards already go before the rest. Those without git are most likely no projects, and least of all the board itself. */
export function offered(folders: readonly Folder[], cards: ReadonlyMap<string, number>): { readonly first: readonly Folder[]; readonly rest: readonly Folder[] } {
  const rank = (f: Folder): number => ((cards.get(f.name) ?? 0) > 0 ? 0 : f.itself ? 3 : f.git ? 1 : 2);
  const sorted = [...folders].sort((a, b) => rank(a) - rank(b));
  const known = sorted.filter((f) => rank(f) < 2).length;
  const first = known === 0 ? sorted.length : Math.min(known, MANY);
  return { first: sorted.slice(0, first), rest: sorted.slice(first) };
}

export const restWords = (rest: readonly Folder[]): string => {
  const n = count(rest.length, ['more folder', 'more folders'], ['папка', 'папки', 'папок']);
  return rest.some((f) => f.git) ? t(n, `Ещё ${n}`) : t(`${n} without git`, `Ещё ${n} без git`);
};

const DAY = 86_400_000;
export function dayWords(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const day = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
  const ago = day(now) - day(then);
  if (ago <= 0) return t('today', 'сегодня');
  if (ago === 1) return t('yesterday', 'вчера');
  return then.toLocaleDateString(locale(), { day: 'numeric', month: 'long', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** The agents the command is for, by the names under which the board knows their settings: the file, and who reads it. */
const AGENTS: readonly (readonly [key: string, file: string, name: string])[] = [
  ['claude', '.mcp.json', 'Claude Code'],
  ['codex', '.codex/config.toml', 'Codex'],
  ['cursor', '.cursor/mcp.json', 'Cursor'],
  ['opencode', 'opencode.json', 'opencode'],
];
const together = (names: readonly string[]): string => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(names);
export const everyAgent = (): string => together(AGENTS.map(([, , name]) => name));

/**
 * Who has the settings, and who was left out: the command skips a file it may not touch, and it can be asked for one agent only. An agent that has come
 * without it has its settings elsewhere: its own, or those of another folder.
 */
export function toldWords({ told, caller }: Pick<FirstSteps, 'told' | 'caller'>): { readonly title: string; readonly without: string | null } {
  if (told.length === 0) {
    return {
      title: t('An agent has come without the command', 'Агент пришёл и без команды'),
      without: t('There are no settings in this folder, so other agents do not know about the board. The command adds them.', 'В этой папке настроек нет, и другие агенты о доске не знают. Настройки добавит команда.'),
    };
  }
  const here = caller?.name ? agentTitle(caller.name) : null;
  const [has, not] = [true, false].map((is) => AGENTS.filter(([key, , name]) => (told.includes(key) || name === here) === is).map(([, , name]) => name)) as [string[], string[]];
  if (has.length === 0 || not.length === 0) return { title: t('The settings are in place', 'Настройки добавлены'), without: null };
  return { title: t(`The settings are in place: ${together(has)}`, `Настройки добавлены: ${together(has)}`), without: t(`Without ${together(not)}. To add what is missing, run the command again and read its answer.`, `Без ${together(not)}. Чтобы добавить, выполните команду ещё раз и прочитайте её ответ.`) };
}

/** What the command writes in the project, and for whom. `local`: git sees none of it. */
export function filesOf(facts: Pick<FirstSteps, 'claude_md' | 'git'> | null, local: boolean): readonly (readonly [file: string, what: string])[] {
  const how = t('how to work with the board', 'как работать с доской');
  const claude = facts?.claude_md === true;
  return [
    ...AGENTS.map(([, file, name]) => [file, name] as const),
    ...(local ? [] : [['AGENTS.md', how] as const]),
    ...(claude ? [[local ? 'CLAUDE.local.md' : 'CLAUDE.md', how] as const] : []),
    ...(local ? [['.git/info/exclude', t('git does not see these files', 'git не увидит этих файлов')] as const] : facts?.git === false ? [] : [['.gitignore', t('the logs of the board stay out of git', 'журналы доски не попадут в git')] as const]),
  ];
}

/** The first words to the agent. */
export const firstWords = (): string =>
  t('Look at the project and propose the first task on the board: what to do and how I will check it.', 'Посмотри проект и предложи на доске первую задачу: что сделать и как я это проверю.');

export const callerWords = (caller: NonNullable<FirstSteps['caller']>): string => {
  const name = caller.name === null ? t('The agent', 'Агент') : agentTitle(caller.name);
  return t(`${name} is connected`, `${name} на связи`);
};
