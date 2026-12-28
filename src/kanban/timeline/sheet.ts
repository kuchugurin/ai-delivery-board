// What a customer reads of the dates, on one page: what is ready, what will be and by what day, what has moved and why. Pure. The words are those of the letter (words.ts): no text of a
// card, no costs, no name of an agent, and nothing of what was written beside a cause for our own people.
import { goesOn, milestoneOf } from '../../domain/board.ts';
import type { Board, Milestone } from '../../domain/board.ts';
import { forecastsOf } from '../../domain/outlook.ts';
import { dayOfMilestone, inOrder, partsOf, standingOf } from '../../domain/timeline.ts';
import { t } from '../../i18n/index.ts';
import { verdictOf } from './verdict.ts';
import { causesOf, dayLong, pausedWords } from './words.ts';

export interface SheetLine {
  readonly id: string;
  readonly title: string;
  readonly kind: 'done' | 'ahead' | 'off';
  /** "готово 13 ноября", "2 января". */
  readonly day: string;
  /** What has happened to the date. An empty string: nothing. */
  readonly note: string;
}
export interface ClientSheet {
  /** The day it was made. */
  readonly on: string;
  /** The project stands still. An empty string: it goes on. */
  readonly stopped: string;
  /** The first line that is not ready. */
  readonly next: SheetLine | null;
  readonly lines: readonly SheetLine[];
}
/** What can be on the sheet, and what is on it at first. */
export interface Choice {
  readonly id: string;
  readonly title: string;
  readonly isOn: boolean;
  /** The board does not expect this date to hold: said to the one who sends the sheet, and not on it. */
  readonly late: string;
}

/** So many of what is ready are on the sheet at first, when there are many lines. */
const [MANY, LAST_READY] = [12, 3];
const all = (board: Board): Milestone[] => inOrder(board.timeline?.milestones ?? []);

export function choicesOf(board: Board, today: string): Choice[] {
  const [list, forecasts, parts] = [all(board), forecastsOf(board, today), partsOf(board)];
  const ready = list.filter((m) => m.reached);
  const old = new Set(list.length > MANY ? ready.slice(0, -LAST_READY).map((m) => m.id) : []);
  return list.map((m) => {
    const verdict = goesOn(m) ? verdictOf(m, standingOf(m, parts.get(m.id)), forecasts.get(m.id), today, false) : null;
    return { id: m.id, title: m.title, isOn: !m.cancelled && !old.has(m.id), late: verdict?.tone === 'late' ? verdict.text : '' };
  });
}

/** Only a date that was told to somebody has a "was": the others are nobody's business. */
function movedWords(m: Milestone, today: string): string {
  const first = m.pinned?.first;
  if (first === undefined || first === m.due) return '';
  const causes = causesOf(m).join('; ');
  return [t(`Was ${dayLong(first, today)}`, `Было ${dayLong(first, today)}`), ...(causes === '' ? [] : [t(`Reason: ${causes}`, `Причина: ${causes}`)])].join('. ');
}

function lineOf(board: Board, m: Milestone, today: string): SheetLine {
  const { open, accepted } = partsOf(board).get(m.id) ?? { open: [], accepted: [] };
  const [day, common] = [dayLong(dayOfMilestone(m), today), { id: m.id, title: m.title }];
  if (m.reached) return { ...common, kind: 'done', day: t(`done on ${day}`, `готово ${day}`), note: open.length > 0 ? t('A part of it is being done again', 'Часть работы переделываем') : '' };
  if (!goesOn(m) || board.timeline?.cancelled) return { ...common, kind: 'off', day: t('will not be done', 'делать не будем'), note: '' };
  const isOver = m.due < today;
  const late = !isOver ? '' : open.length === 0 && accepted.length > 0 ? t('The work is done, the last check is left', 'Работа сделана, осталась последняя проверка') : t('Not ready yet', 'Ещё не готово');
  return { ...common, kind: 'ahead', day, note: [late, movedWords(m, today)].filter((x) => x !== '').join('. ') };
}

/** `shown`: the ids of the milestones that are on it. */
export function sheetOf(board: Board, today: string, shown: ReadonlySet<string>): ClientSheet {
  const lines = all(board).filter((m) => shown.has(m.id)).map((m) => lineOf(board, m, today));
  return {
    on: `${dayLong(today, today)} ${today.slice(0, 4)}`,
    stopped: board.timeline?.cancelled ? t('The project is cancelled.', 'Проект отменён.') : pausedWords(board, today),
    next: lines.find((x) => x.kind === 'ahead' && !((milestoneOf(board, x.id)?.due ?? '') < today)) ?? null,
    lines,
  };
}
