// The timeline in words: days, how far a date has moved, the forecast, a milestone for a letter. Pure and in one place, so that a table, a window and a
// letter say the same thing in the same words.
import { causeTitle, goesOn, isValidDate, localIso, milestoneOf, pauseOn } from '../../domain/board.ts';
import type { Board, Milestone, Shift } from '../../domain/board.ts';
import type { Forecast, Laid } from '../../domain/outlook.ts';
import { daysTo, inOrder, isMoment, partsOf } from '../../domain/timeline.ts';
import { count, locale, t } from '../../i18n/index.ts';

// ---------------------------------------------------------------------------------------------- days

/** So far away a day needs its year: "5 Jan" at the end of December is the next one, and nobody asks. */
const FAR = 270;
/** To make a format costs more than all the rest of a row, and while a milestone is carried every date is said anew. */
const formats = new Map<string, Intl.DateTimeFormat>();
function inUtc(day: string, how: { readonly day: 'numeric'; readonly month: 'long' | 'short' }): string {
  // Written into the file by hand in another form it is shown as it is: one slip must not take the whole page away.
  if (!isValidDate(day)) return day;
  const key = `${locale()} ${how.month}`;
  const format = formats.get(key) ?? new Intl.DateTimeFormat(locale(), { ...how, timeZone: 'UTC' });
  formats.set(key, format);
  return format.format(new Date(`${day}T00:00:00Z`));
}
const yearOf = (day: string, today: string): string => (Math.abs(daysTo(today, day)) > FAR ? ` ${day.slice(0, 4)}` : '');

/** "18 марта"; far away "18 марта 2028". */
export const dayLong = (day: string, today: string): string => inUtc(day, { day: 'numeric', month: 'long' }) + yearOf(day, today);
/** "18 мар": Russian puts a full stop after a short month, which in a table is noise. */
export const dayShort = (day: string, today: string): string => inUtc(day, { day: 'numeric', month: 'short' }).replace('.', '') + yearOf(day, today);
/** The day of a moment, by the clock of the one who looks. What is not a moment is given back as it was written. */
export const localDay = (at: string): string => (at.length > 10 && isMoment(at) ? localIso(new Date(at)) : at).slice(0, 10);

/** A day as it was typed, also one that does not exist: "31 февраля". */
function typedDay(day: string): string {
  const first = `${day.slice(0, 8)}01`;
  return dayLong(first, first).replace('1', String(Number(day.slice(8))));
}
/** The field has taken the nearest day for one that does not exist. */
export const insteadWords = (none: string, day: string): string =>
  t(`There is no ${typedDay(none)}, so it is ${typedDay(day)}`, `Дня ${typedDay(none)} нет, взято ${typedDay(day)}`);

export const daysWords = (n: number): string => count(n, ['day', 'days'], ['день', 'дня', 'дней']);
const weeksWords = (n: number): string => count(n, ['week', 'weeks'], ['неделю', 'недели', 'недель']);
/** "на 2 недели позже", "3 days earlier"; an empty string for the same day. */
export function shiftWords(from: string, to: string): string {
  const days = daysTo(from, to);
  const n = Math.abs(days);
  if (n === 0) return '';
  const span = n % 7 === 0 ? weeksWords(n / 7) : daysWords(n);
  return days > 0 ? t(`${span} later`, `на ${span} позже`) : t(`${span} earlier`, `на ${span} раньше`);
}

// ---------------------------------------------------------------------------------------------- the forecast

export const forecastHint = (): string =>
  t(
    'By what day the cards of a milestone will be accepted if you go on as in the last three weeks: in the order of the dates and without new cards. The second day is the safer one.',
    'К какому дню примут карточки точки, если и дальше идти, как последние три недели: по порядку дат и без новых карточек. Второй день - с запасом.',
  );

/** Why there is no day, for somebody who looks for it. An empty string: there is nothing to say. */
export function silence(f: Forecast): string {
  if (f.why === 'young') {
    return t(
      'The board names a day two weeks after the first card is accepted. Cards accepted outside of milestones do not count.',
      'День назовём через две недели после первой принятой карточки. Те, что приняли вне точек, не в счёт.',
    );
  }
  if (f.why === 'few') {
    return t(
      'To count a pace, cards of milestones have to be accepted on three different days of the last three weeks. The day of the very first one does not count.',
      'Чтобы посчитать темп, карточки точек нужно принимать хотя бы в три разных дня за последние три недели. День самой первой не считается.',
    );
  }
  if (f.why === 'far') return t('At this pace the work goes beyond nine weeks, too far ahead to name a day.', 'Работы больше чем на девять недель: так далеко по темпу не посчитать.');
  if (f.why === 'paused') return t('There is no forecast: the project is cancelled, or its pause has no last day.', 'Прогноза нет: проект отменён или у паузы нет последнего дня.');
  return '';
}

/** "12-26 янв", "28 дек - 12 янв". */
export const daysBetween = (from: string, to: string, today: string): string =>
  from === to ? dayShort(to, today) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}-${dayShort(to, today)}` : `${dayShort(from, today)} - ${dayShort(to, today)}`;

/** Beside its band on the scale. An empty string: there is no band. */
export function bandWords(f: Forecast | undefined, today: string): string {
  if (f === undefined || f.likely === null) return '';
  const likely = dayShort(f.likely, today);
  const days = f.safe === null ? t(`${likely} or later`, `${likely} или позже`) : f.safe === f.likely ? likely : daysBetween(f.likely, f.safe, today);
  return t(`forecast ${days}`, `прогноз ${days}`);
}

/** The same as a sentence, with the reason when there is no day: for a hint and for the window where a date is chosen. */
export function forecastWords(f: Forecast | undefined, open: number, today: string): string {
  if (f === undefined || f.why === 'nothing_open') return '';
  if (f.why === 'handed_over') return t(`Left to accept: ${open}.`, `Осталось принять: ${open}.`);
  if (f.likely === null) return silence(f);
  const likely = dayLong(f.likely, today);
  if (f.safe === null) return t(`At this pace: by ${likely} or later.`, `По темпу: к ${likely} или позже.`);
  return f.safe === f.likely
    ? t(`At this pace: by ${likely}.`, `По темпу: к ${likely}.`)
    : t(`At this pace: by ${likely}, to be safe - by ${dayLong(f.safe, today)}.`, `По темпу: к ${likely}, с запасом - к ${dayLong(f.safe, today)}.`);
}

// ---------------------------------------------------------------------------------------------- the days of a card

/** Nearer than this a day is named as it is. Further the pace does not hold so exactly, and only the part of the month is named. */
const NAMED = 21;
/** "середина января". */
function partOfMonth(day: string): string {
  const [date, month] = [Number(day.slice(8)), inUtc(day, { day: 'numeric', month: 'long' }).replace(/\d+/, '').trim()];
  return date <= 10 ? t(`early ${month}`, `начало ${month}`) : date <= 20 ? t(`mid-${month}`, `середина ${month}`) : t(`late ${month}`, `конец ${month}`);
}
/** In the column beside the card: when its turn comes. */
export const laidWords = (x: Laid, today: string): string =>
  x.kind === 'far'
    ? t('not soon', 'не скоро')
    : daysTo(today, x.to) > NAMED
      ? partOfMonth(x.to)
      : x.kind === 'even'
        ? t(`until ${dayShort(x.to, today)}`, `до ${dayShort(x.to, today)}`)
        : t(`by ${dayShort(x.to, today)}`, `к ${dayShort(x.to, today)}`);
export const evenWords = (): string => t('The days are shared evenly up to the date. This is not a forecast yet', 'Дни поделены поровну до даты. Это ещё не прогноз');
/** The same as sentences: both days of the forecast, or why it is none. `due`: the date of its milestone. */
export function laidHint(x: Laid, due: string | undefined, today: string): string {
  const late = x.late && due !== undefined ? [t(`Its milestone is earlier: ${dayLong(due, today)}`, `Дата точки раньше: ${dayLong(due, today)}`)] : [];
  if (x.kind === 'far') return [t('At this pace its turn comes in more than two months', 'При нынешнем темпе очередь дойдёт больше чем через два месяца'), ...late].join('. ');
  if (x.kind === 'even') return [x.from === x.to ? dayLong(x.to, today) : `${dayLong(x.from, today)} - ${dayLong(x.to, today)}`, evenWords(), ...late].join('. ');
  const likely = dayLong(x.to, today);
  const safe = x.safe === null ? t('to be safe - more than two months ahead', 'с запасом - больше чем через два месяца') : x.safe === x.to ? '' : t(`to be safe - ${dayLong(x.safe, today)}`, `с запасом - ${dayLong(x.safe, today)}`);
  return [[t(`Most likely ${likely}`, `Скорее всего ${likely}`), safe].filter((w) => w !== '').join(', '), t('If the pace stays as it is', 'Если темп не изменится'), ...late].join('. ');
}

// ---------------------------------------------------------------------------------------------- what has become of a date

/** The moves since somebody has counted on the date; of one nobody counts on, all of them. Moments of two zones are not in order as text. */
function movesOf({ pinned, shifts }: Milestone): readonly Shift[] {
  return pinned ? shifts.filter((s) => !(Date.parse(s.at) < Date.parse(pinned.at))) : shifts;
}

/** So many moves are told one by one. */
const TOLD = 5;
/** Why a date moved, as it was said: the cause, the words, the day it happened. */
export function whyWords({ cause, reason = '', day }: Shift, today: string): string {
  // With "something else" its words say all there is to say.
  const words = [cause === undefined || (cause === 'other' && reason !== '') ? '' : causeTitle(cause), reason].filter((x) => x !== '').join(': ');
  return words === '' || day === undefined ? words : `${words} (${dayLong(day, today)})`;
}
/**
 * For our own people, a line for every move of a pinned date: when, who, how far, after which milestone, why. And how much the work has grown since the
 * date was promised.
 */
export function pinnedLines(board: Pick<Board, 'timeline'>, m: Milestone, cards: number, today: string): string[] {
  if (!m.pinned) return [];
  const moves = movesOf(m);
  const told = moves.slice(-TOLD).map((s) => {
    const along = milestoneOf(board, s.with)?.title;
    const why = whyWords(s, today);
    return `${dayShort(localDay(s.at), today)}${s.by ? `, ${s.by}` : ''}: ${shiftWords(s.from, s.to)}${along === undefined ? '' : t(` along with "${along}"`, ` вслед за "${along}"`)}${why === '' ? '' : `. ${why}`}`;
  });
  return [
    ...(moves.length > TOLD ? [t(`Moves before these: ${moves.length - TOLD}`, `Сдвигов до этого: ${moves.length - TOLD}`)] : []),
    ...told,
    ...(m.pinned.cards === cards ? [] : [t(`Cards then: ${m.pinned.cards}, now: ${cards}`, `Карточек тогда: ${m.pinned.cards}, сейчас: ${cards}`)]),
  ];
}

// ---------------------------------------------------------------------------------------------- for a letter

/** Why the date is another one by now, for somebody outside: the titles of the causes. "Something else" says nothing to them, and the words beside it are for our own. */
export const causesOf = (m: Milestone): string[] => [...new Set(movesOf(m).flatMap((s) => (s.cause === undefined || s.cause === 'other' ? [] : [causeTitle(s.cause).toLowerCase()])))];

/** One milestone in a line. */
function lineOf(board: Board, m: Milestone, today: string): string {
  const { open, accepted } = partsOf(board).get(m.id) ?? { open: [], accepted: [] };
  if (m.reached) {
    const on = dayLong(m.reached.on, today);
    const back = count(open.length, ['card was', 'cards were'], ['карточку', 'карточки', 'карточек']);
    return open.length === 0
      ? t(`"${m.title}": done on ${on}.`, `"${m.title}": готово ${on}.`)
      : t(`"${m.title}": was done on ${on}, then ${back} sent back.`, `"${m.title}": готово ${on}, после этого вернули ${back} на доработку.`);
  }
  if (m.cancelled || board.timeline?.cancelled) return t(`"${m.title}": cancelled.`, `"${m.title}": отменено.`);
  const [all, due] = [open.length + accepted.length, dayLong(m.due, today)];
  const [isReady, isOver] = [all > 0 && open.length === 0, m.due < today];
  const first = m.pinned?.first;
  const causes = causesOf(m).join('; ');
  return [
    !isOver
      ? t(`"${m.title}": by ${due}.`, `"${m.title}": к ${due}.`)
      : isReady
      ? t(`"${m.title}": was due by ${due}, all its cards are accepted.`, `"${m.title}": ждали к ${due}, все карточки приняты.`)
      : t(`"${m.title}": was due by ${due}, not ready yet.`, `"${m.title}": ждали к ${due}, ещё не готово.`),
    ...(first === undefined || first === m.due ? [] : [t(`It was ${dayLong(first, today)}.${causes ? ` Reason: ${causes}.` : ''}`, `Было ${dayLong(first, today)}${causes ? `, причина: ${causes}` : ''}.`)]),
    ...(all === 0 || (isOver && isReady) ? [] : [t(`Accepted: ${accepted.length} of ${all}.`, `Принято: ${accepted.length} из ${all}.`)]),
  ].join(' ');
}

/** The project stands still, and the dates with it. An empty string: it goes on. */
export function pausedWords(board: Board, today: string): string {
  const pause = board.timeline?.cancelled ? null : pauseOn(board, today);
  if (!pause) return '';
  const from = dayLong(pause.from, today);
  if (pause.to === undefined) return t(`The project has been paused since ${from}, so the dates may move.`, `Проект на паузе с ${from}, даты могут сдвинуться.`);
  if (pause.to === pause.from) return t(`The project is paused on ${from}.`, `Проект на паузе ${from}.`);
  return t(`The project is paused from ${from} to ${dayLong(pause.to, today)}.`, `Проект на паузе с ${from} по ${dayLong(pause.to, today)}.`);
}

/** A milestone for somebody who does not see the board. Of the reasons only the title is given: what the human wrote beside it was written for their own. */
export const letterOf = (board: Board, m: Milestone, today: string): string => [lineOf(board, m, today), goesOn(m) ? pausedWords(board, today) : ''].filter((x) => x !== '').join(' ');

/** The whole plan, a line for a milestone: the last one reached and all that go on. What stops the project stops all of them, and is said first. */
export function letterOfAll(board: Board, today: string): string {
  const all = inOrder(board.timeline?.milestones ?? []);
  const [last, isCancelled] = [all.filter((m) => m.reached).at(-1), board.timeline?.cancelled !== undefined];
  const first = isCancelled ? t('The project is cancelled.', 'Проект отменён.') : pausedWords(board, today);
  return [...(first === '' ? [] : [first]), ...[...(last ? [last] : []), ...(isCancelled ? [] : all.filter(goesOn))].map((m) => lineOf(board, m, today))].join('\n');
}
