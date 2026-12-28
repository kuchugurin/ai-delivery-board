// Whether a milestone will be ready in time, in one word, and what would help it. Pure. The word follows from the forecast (outlook.ts) and the date; every step that is proposed is
// tried on a copy of the board, and its forecast is counted anew.
import { goesOn } from '../../domain/board.ts';
import type { Board, Milestone } from '../../domain/board.ts';
import { FURTHEST, forecastsOf } from '../../domain/outlook.ts';
import type { Forecast } from '../../domain/outlook.ts';
import { daysTo, inOrder, movesAlong, partsOf, standingOf, waitsForHuman } from '../../domain/timeline.ts';
import type { Move, Parts, Standing } from '../../domain/timeline.ts';
import { count, t } from '../../i18n/index.ts';
import { withMoves } from './dialogs.ts';
import { queued } from './plan.ts';
import { dayLong, daysWords, silence } from './words.ts';

/** Red: it will not hold. Amber: it waits for the person who looks. Strong: worth a look. Calm: nothing to do. */
export type Tone = 'late' | 'waits' | 'strong' | 'calm';
export interface Verdict {
  readonly text: string;
  readonly tone: Tone;
  readonly hint: string;
  /** Something can be done about it. */
  readonly needsHelp: boolean;
}
const said = (text: string, tone: Tone = 'calm', hint = '', needsHelp = false): Verdict => ({ text, tone, hint, needsHelp });

/** `null`: nothing to say, or a button stands there instead. */
export function verdictOf(m: Pick<Milestone, 'due' | 'cancelled'>, standing: Standing, f: Forecast | undefined, today: string, lead: boolean): Verdict | null {
  if (standing === 'reached') return null;
  if (standing === 'cancelled') return said(t('cancelled', 'отменена'), 'calm', m.cancelled?.reason);
  if (f?.why === 'paused') return said(t('paused', 'на паузе'), 'calm', silence(f));
  if (standing === 'empty') return said(t('no cards', 'нет карточек'), 'calm', t('Choose what has to be done by this day', 'Выберите, что нужно сделать к этому дню'));
  if (standing === 'accepted') return lead ? null : said(t('all accepted', 'всё принято'));
  const behind = daysTo(m.due, today);
  if (behind > 0) return said(t(`${daysWords(behind)} overdue`, `просрочена на ${daysWords(behind)}`), 'late', t('The day has passed and not all of it is accepted', 'День прошёл, а принято не всё'), true);
  if (standing === 'handed_over') return lead ? said(t('waits only for you', 'ждёт только вас'), 'waits', t('All that is left waits to be accepted', 'Всё, что осталось, ждёт приёмки')) : said(t('waits to be accepted', 'ждёт приёмки'));
  if (f === undefined) return null;
  const isFarAway = f.late && f.likely === null;
  if (isFarAway) return said(t('will not make it', 'не успеваем'), 'late', silence(f), true);
  // Further than the board looks, and the date is nearer than that.
  const isBeyond = f.why === 'far' && daysTo(today, m.due) <= FURTHEST;
  if (f.likely === null && !isBeyond) return said(t('too early to tell', 'рано судить'), 'calm', silence(f));
  const over = f.likely === null ? 1 : daysTo(m.due, f.likely);
  if (f.late) return said(t(`${daysWords(over)} short`, `не хватает ${daysWords(over)}`), 'late', t('Not even twice as fast would make it by this day', 'К этой дате не успеть и вдвое быстрее'), true);
  if (over > 0) return said(t('faster is needed', 'нужно быстрее'), 'strong', t('At this pace it will not be ready, but less than twice the pace would do', 'При нынешнем темпе не успеть, но разница меньше, чем вдвое'), true);
  if (f.safe === null || f.safe > m.due) return said(t('just in time', 'впритык'), 'strong', t('At this pace it will be ready, with no days to spare', 'По темпу успеваем, но без запаса'), true);
  const spare = daysTo(f.safe, m.due);
  return said(spare === 0 ? t('in time', 'успеваем') : t(`${daysWords(spare)} to spare`, `запас ${daysWords(spare)}`), 'calm', t('Between the safe day of the forecast and the date', 'От надёжного дня прогноза до даты'));
}

// ---------------------------------------------------------------------------------------------- what would help

export interface Step {
  /** Accept what waits, put the last card into the next milestone, move the date. */
  readonly kind: 'accept' | 'next' | 'shift';
  readonly text: string;
  /** What it would look like after that. */
  readonly forecast: Forecast | undefined;
  readonly verdict: Verdict | null;
  readonly due: string;
  /** The card that would leave, and the milestone it would come to. */
  readonly card?: string;
  readonly into?: string;
}

/** A date somebody counts on does not travel with another one. */
export const movesWith = (board: Board, m: Milestone, to: string): Move[] => {
  const pinned = new Set((board.timeline?.milestones ?? []).filter((x) => x.pinned).map((x) => x.id));
  return [{ id: m.id, from: m.due, to }, ...movesAlong(board, m, to).filter((x) => !pinned.has(x.id))];
};

/** The steps that are there for this milestone, each with the forecast after it. */
export function stepsOf(board: Board, m: Milestone, parts: Parts, today: string): Step[] {
  const after = (next: Board): Pick<Step, 'forecast' | 'verdict' | 'due'> => {
    const [is, forecast] = [next.timeline?.milestones.find((x) => x.id === m.id) ?? m, forecastsOf(next, today).get(m.id)];
    return { forecast, verdict: verdictOf(is, standingOf(is, partsOf(next).get(m.id)), forecast, today, false), due: is.due };
  };
  const [open, steps] = [queued(parts.open), [] as Step[]];
  const waiting = new Set(open.filter((c) => waitsForHuman(c.stage)).map((c) => c.id));
  if (waiting.size > 0 && waiting.size < open.length) {
    const n = waiting.size;
    steps.push({
      kind: 'accept',
      text: t(`Accept ${count(n, ['card that waits', 'cards that wait'], ['', '', ''])} for you`, `Принять ${count(n, ['', ''], ['карточку, что ждёт', 'карточки, что ждут', 'карточек, что ждут'])} вас`),
      ...after({ ...board, cards: board.cards.map((c) => (waiting.has(c.id) ? { ...c, stage: 'release' as const } : c)) }),
    });
  }
  const last = open.filter((c) => c.stage === 'inbox').at(-1);
  const next = inOrder((board.timeline?.milestones ?? []).filter((x) => goesOn(x) && x.id !== m.id && x.due > m.due))[0];
  if (last && next && open.length > 1) {
    steps.push({
      kind: 'next',
      text: t(`Leave "${last.title}" for the next milestone`, `Перенести "${last.title}" в следующую точку`),
      ...after({ ...board, cards: board.cards.map((c) => (c.id === last.id ? { ...c, milestone: next.id } : c)) }),
      card: last.id,
      into: next.id,
    });
  }
  const safe = forecastsOf(board, today).get(m.id)?.safe;
  if (safe && safe > m.due) steps.push({ kind: 'shift', text: t(`Move the date to ${dayLong(safe, today)}`, `Сдвинуть дату на ${dayLong(safe, today)}`), ...after(withMoves(board, movesWith(board, m, safe))) });
  return steps;
}
