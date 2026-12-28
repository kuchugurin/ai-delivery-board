// The page "Waiting for you" without its drawing: the words of a line, and which line is opened after a decision. What waits is in domain/waiting.ts.
import type { Card } from '../../domain/board';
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
}
/** The agent knows nothing of it yet, and only the person can say it. */
export const isUntold = ({ words, told }: Pick<Decided, 'words' | 'told'>): boolean => words !== null && !told;
export const decidedWord = (d: Pick<Decided, 'what' | 'words' | 'told'>): string =>
  isUntold(d) ? t('tell the agent', 'напишите агенту') : d.what === 'accepted' ? t('accepted', 'принята') : d.what === 'returned' ? t('sent back', 'возвращена') : t('answered', 'отвечено');

/**
 * What was decided here, by what the board knows now: an agent may have heard of it by itself, or it does not hold any more, because the work was handed over
 * anew, accepted or put away in another place. Then there is nothing to say. `asOf`: when the board was asked.
 */
export const asHeard = (decided: readonly Decided[], unheard: readonly Unheard[] | null, asOf: number): readonly Decided[] =>
  unheard === null ? decided : decided.map((d) => (!isUntold(d) || d.at >= asOf || unheard.some((u) => lineKey(u) === lineKey(d.line) && sameTime(u.at, d.saved)) ? d : { ...d, words: null }));
/** Whether the card is still as this decision has left it. */
export const holds = (d: Pick<Decided, 'line' | 'saved'>, card: Card | undefined): boolean =>
  card !== undefined && decidedOn(card).some((x) => x.question === d.line.question && sameTime(x.at, d.saved));

/** The line that opens after this one has been decided: the one that stood under it, and after the last one the first that is left. */
export function nextAfter(lines: readonly WaitingLine[], decided: Pick<WaitingLine, 'project' | 'id' | 'question'>): WaitingLine | null {
  const key = lineKey(decided);
  const at = lines.findIndex((l) => lineKey(l) === key);
  const left = lines.filter((l) => lineKey(l) !== key);
  return left[at] ?? left[0] ?? null;
}

/** What still waits, after what was decided here. `asOf`: when the list was asked for. What is in a list of a later time waits again: other work, or other code. */
export const stillWaits = (lines: readonly WaitingLine[], decided: readonly Decided[], asOf: number): WaitingLine[] =>
  lines.filter((l) => !decided.some((d) => d.at >= asOf && lineKey(d.line) === lineKey(l)));
