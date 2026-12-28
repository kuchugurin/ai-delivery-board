// The page "Waiting for you" without its drawing: the words of a line, and which line is opened after a decision. What waits is in domain/waiting.ts.
import type { Card } from '../../domain/board';
import { ALONE, aloneWord } from '../../domain/together';
import type { Alone } from '../../domain/together';
import { WAITS_FOR, decidedOn, lineKey, sameTime } from '../../domain/waiting';
import type { Unheard, WaitingLine, WaitsFor } from '../../domain/waiting';
import { count, t } from '../../i18n';

const TITLES: Readonly<Record<WaitsFor, readonly [en: string, ru: string]>> = {
  question: ['Questions to you', 'Вопросы к вам'],
  ready: ['Can be accepted', 'Можно принять'],
  check: ['For you to check', 'Проверяете вы'],
  unmet: ['Not everything holds', 'Выполнено не всё'],
  code: ['The code has changed after it was accepted', 'Код изменился после приёмки'],
  milestone: ['Milestones', 'Контрольные точки'],
};
export const groupTitle = (waits: WaitsFor): string => t(...TITLES[waits]);

/** The groups that have something in them, in their order. */
export const groupsOf = (lines: readonly WaitingLine[]): { readonly waits: WaitsFor; readonly lines: readonly WaitingLine[] }[] =>
  WAITS_FOR.map((waits) => ({ waits, lines: lines.filter((l) => l.waits === waits) })).filter((g) => g.lines.length > 0);

/** The word at the end of a line: how much of the work is met, or what is asked of the person. */
export function wordOf({ waits, met }: Pick<WaitingLine, 'waits' | 'met'>): string {
  if (waits === 'question') return t('a question', 'вопрос');
  if (waits === 'check') return t('for you to check', 'проверить вам');
  if (waits === 'code') return t('new code', 'новый код');
  if (waits === 'milestone') return t('is that all?', 'это всё?');
  // Its own criteria are all met: it breaks what was accepted before.
  if (waits === 'unmet' && met !== null && met[0] === met[1]) return t('breaks earlier work', 'ломает прежнее');
  return met === null ? '' : t(`${met[0]} of ${met[1]}`, `${met[0]} из ${met[1]}`);
}

// ------------------------------------------------------------------------------------------- what is accepted together

/** A line of the list as it is drawn. Calm work of one project is one line (domain/together.ts), and `members` are the cards behind it. */
export interface Row extends WaitingLine {
  readonly members?: readonly WaitingLine[];
}
/** What the person has set aside, or what has changed while they read the list of the group: it does not come back into it, while it waits for the same reason. */
export interface Apart {
  readonly why: 'you' | 'changed' | Alone;
  /** What has changed. */
  readonly words: string | null;
  /** `since` of the line: handed over anew, it is other work. */
  readonly since: string | null;
}
export type SetApart = ReadonlyMap<string, Apart>;
export const apartOf = (apart: SetApart, line: WaitingLine): Apart | null => {
  const it = apart.get(lineKey(line));
  return it?.since === line.since ? it : null;
};
/** Why the board has left a card, by the code it gave. Whatever else it says is told in its own words, and next time the list knows it by itself. */
export const apartFor = (why: string): Apart['why'] => ALONE.find((x) => x === why) ?? 'changed';

const oldest = (lines: readonly WaitingLine[]): string | null => lines.reduce<string | null>((first, { since }) => (since !== null && (first === null || Date.parse(since) < Date.parse(first)) ? since : first), null);
const same = <T,>(all: readonly T[]): T | null => (all.every((x) => x === all[0]) ? (all[0] ?? null) : null);

/** The line is one card, or one question or milestone, and can be opened on the board. That of a group, and of one press on several cards, is not. */
export const isOne = ({ id }: Pick<WaitingLine, 'id'>): boolean => /^[A-Z]/.test(id);

/** The line of a group. It has no number of its own, so its key is that of no card. */
export const groupRow = (members: readonly WaitingLine[]): Row => {
  const [first] = members as readonly [WaitingLine];
  return {
    ...first, id: '', title: t('Checked by another agent', 'Проверил другой агент'), since: oldest(members), agent: same(members.map((l) => l.agent)), yours: members.every((l) => l.yours), person: same(members.map((l) => l.person)), met: null, members,
  };
};

/** The lines as they are drawn: two calm cards of one project or more are one line, and it stands where the first of them would. */
export function rowsOf(lines: readonly WaitingLine[], apart: SetApart): Row[] {
  const calm = (l: WaitingLine): boolean => l.waits === 'ready' && l.alone === null && apartOf(apart, l) === null;
  const groups = new Map<string, WaitingLine[]>();
  for (const l of lines) if (calm(l)) groups.set(l.project, [...(groups.get(l.project) ?? []), l]);
  const grouped = [...groups.values()].filter((g) => g.length > 1);
  const inGroup = new Set(grouped.flat());
  const at = lines.findIndex((l) => l.waits === 'ready');
  // Groups first, then one by one; what is not work that is ready keeps its place.
  return at === -1 ? [...lines] : [...lines.slice(0, at), ...grouped.map(groupRow), ...lines.slice(at).filter((l) => !inGroup.has(l))];
}

/** The calm work of one board, which the board itself offers to accept together. `null`: there is none, or one card, which has nobody to be accepted with. */
export const groupHere = (lines: readonly WaitingLine[], apart: SetApart): Row | null => rowsOf(lines, apart).find((r) => r.members !== undefined) ?? null;

export interface Section {
  readonly id: string;
  readonly title: string;
  /** How many wait there; the cards of a group are counted one by one. */
  readonly count: number;
  readonly rows: readonly Row[];
}
/** The list with its headings. */
export function sectionsOf(rows: readonly Row[]): Section[] {
  const together = rows.filter((r) => r.members !== undefined);
  const rest = groupsOf(rows.filter((r) => r.members === undefined)).map(({ waits, lines }): Section => {
    const alone = waits === 'ready' && together.length > 0;
    return { id: waits, title: alone ? t('Accept one by one', 'Принять по одной') : groupTitle(waits), count: lines.length, rows: lines };
  });
  if (together.length === 0) return rest;
  const group: Section = { id: 'together', title: t('Can be accepted together', 'Можно принять вместе'), count: together.reduce((n, r) => n + (r.members?.length ?? 0), 0), rows: together };
  const at = rest.findIndex((s) => s.id !== 'question');
  return at === -1 ? [...rest, group] : [...rest.slice(0, at), group, ...rest.slice(at)];
}

/** The word at the end of a line as it stands in the list, and its colour. Work that is ready says why it is accepted by itself. */
export function rowWord(row: Row, apart: SetApart): { readonly word: string; readonly tone: string } {
  if (row.members !== undefined) return { word: t('no remarks', 'замечаний нет'), tone: 'ready' };
  const why = row.waits === 'ready' ? (apartOf(apart, row)?.why ?? row.alone ?? null) : null;
  if (why === null) return { word: wordOf(row), tone: row.waits };
  return { word: why === 'you' ? t('set aside by you', 'отложили вы') : why === 'changed' ? t('changed', 'изменилась') : aloneWord(why), tone: 'alone' };
}

/** The same by the buttons, in a sentence. `null`: the line by the buttons says it by itself, with the names. */
export function aloneSaid(why: Apart['why'] | null, words: string | null): string | null {
  if (why === 'changed') return words === null ? null : t(`Changed while you were reading: ${words}`, `Изменилось, пока вы читали: ${words}`);
  if (why === null || why === 'you' || why === 'checks' || why === 'earlier' || why === 'before') return null;
  return {
    question: t('An agent has a question on this card', 'На карточке есть вопрос агента'),
    large: t('A large task', 'Крупная задача'),
    sensitive: t('Sensitive data', 'Чувствительные данные'),
    code: t('The checks on GitHub have not passed yet, or changes are requested', 'Проверки на GitHub ещё не прошли, или просят правки'),
    itself: t('No other agent has checked this work', 'Другой агент эту работу не проверял'),
    nobody: t('It is not known who checked this work', 'Неизвестно, кто проверил эту работу'),
    unseen: t('The board has not seen the code of this work', 'Доска не видела код этой работы'),
  }[why];
}

const [HOUR, DAY] = [60, 24 * 60];
/** How long it waits, in one number: whoever looks at the list wants to know whether these are minutes or days. */
export function waited(since: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(since)) / 60_000);
  if (minutes < 5) return t('a few minutes', 'несколько минут');
  if (minutes < HOUR) return t(`${minutes - (minutes % 5)} minutes`, `${minutes - (minutes % 5)} минут`);
  if (minutes < DAY) return count(Math.floor(minutes / HOUR), ['hour', 'hours'], ['час', 'часа', 'часов']);
  return count(Math.floor(minutes / DAY), ['day', 'days'], ['день', 'дня', 'дней']);
}

/** What the person has decided on this page. */
export interface Decided {
  readonly line: WaitingLine;
  readonly what: 'accepted' | 'returned' | 'answered';
  /** For the chat of the agent, which knows nothing yet: the board does not wake agents. `null`: there is nothing to say. */
  readonly words: string | null;
  /** The words have been copied. */
  readonly told: boolean;
  /** What opens after it. */
  readonly next: WaitingLine | null;
  /** When: a list that was asked for before that does not know of it. */
  readonly at: number;
  /** The same by the clock of the board, as it stands on the card. Not there where there is nothing to say. */
  readonly saved?: string;
  /** Accepted by one press: these cards. `line` is then a line of its own, or the card when there was one. */
  readonly cards?: readonly WaitingLine[];
  /** With `cards`: what was to be accepted as well and has stayed, with the reason. */
  readonly stayed?: ReadonlyArray<{ readonly line: WaitingLine; readonly words: string }>;
}
/** One press on several cards, as it stands among what is decided. */
export const settledRow = (cards: readonly WaitingLine[]): WaitingLine => {
  const [first] = cards as readonly [WaitingLine];
  return cards.length === 1 ? first : { ...first, agent: same(cards.map((l) => l.agent)), id: `+${first.id}`, title: `${count(cards.length, ['task', 'tasks'], ['задача', 'задачи', 'задач'])} ${t('together', 'вместе')}` };
};
/** What was decided about this line. A card that was accepted with others is found among them. */
export function decisionOn(decided: readonly Decided[], line: WaitingLine): Decided | null {
  const key = lineKey(line);
  const own = decided.find((d) => lineKey(d.line) === key);
  if (own !== undefined) return own;
  const along = decided.find((d) => d.cards?.some((l) => lineKey(l) === key));
  return along === undefined ? null : { ...along, line, cards: undefined, stayed: undefined };
}
/** The agent knows nothing of it yet, and only the person can say it. */
export const isUntold = ({ words, told }: Pick<Decided, 'words' | 'told'>): boolean => words !== null && !told;
export const decidedWord = (d: Pick<Decided, 'what' | 'words' | 'told' | 'cards'>): string =>
  isUntold(d) ? t('tell the agent', 'напишите агенту') : d.what === 'accepted' ? ((d.cards?.length ?? 1) > 1 ? t('accepted', 'приняты') : t('accepted', 'принята')) : d.what === 'returned' ? t('sent back', 'возвращена') : t('answered', 'отвечено');

/**
 * What was decided here, by what the board knows now: an agent may have heard of it by itself, or it does not hold any more, because the work was handed over
 * anew, accepted or put away in another place. Then there is nothing to say. `asOf`: when the board was asked.
 */
export const asHeard = (decided: readonly Decided[], unheard: readonly Unheard[] | null, asOf: number): readonly Decided[] =>
  unheard === null ? decided : decided.map((d) => (!isUntold(d) || d.at >= asOf || unheard.some((u) => lineKey(u) === lineKey(d.line) && sameTime(u.at, d.saved)) ? d : { ...d, words: null }));
/** Whether the card is still as this decision has left it. */
export const holds = (d: Pick<Decided, 'line' | 'saved'>, card: Card | undefined): boolean =>
  card !== undefined && decidedOn(card).some((x) => x.question === d.line.question && sameTime(x.at, d.saved));

/**
 * The line that opens after this one has been decided: the one that stood under it, and after the last one the first that is left. After a card of a group,
 * what is left of the group.
 */
export function nextAfter(rows: readonly Row[], decided: Pick<WaitingLine, 'project' | 'id' | 'question'>): Row | null {
  const key = lineKey(decided);
  const at = rows.findIndex((r) => lineKey(r) === key || r.members?.some((l) => lineKey(l) === key));
  const row = rows[at];
  const others = row === undefined || lineKey(row) === key ? [] : (row.members ?? []).filter((l) => lineKey(l) !== key);
  if (others.length > 0) return others.length > 1 ? groupRow(others) : (others[0] as WaitingLine);
  const left = rows.filter((r) => r !== row);
  return left[at] ?? left[0] ?? null;
}

/** What still waits, after what was decided here. `asOf`: when the list was asked for. What is in a list of a later time waits again: other work, or other code. */
export const stillWaits = (lines: readonly WaitingLine[], decided: readonly Decided[], asOf: number): WaitingLine[] =>
  lines.filter((l) => !decided.some((d) => d.at >= asOf && [d.line, ...(d.cards ?? [])].some((x) => lineKey(x) === lineKey(l))));
