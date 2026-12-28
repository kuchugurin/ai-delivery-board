// The milestones of a file of Excel: a sheet that says what will be ready and by what day. It is the second sheet of the empty table, it is taken away from
// a board together with its cards, or it is somebody's own: it is known by the names of these two columns. A pure module with no I/O and no clock.
import { LIMITS, goesOn, isValidDate } from '../domain/board';
import type { Milestone } from '../domain/board';
import { inOrder } from '../domain/timeline';
import type { Column, Table } from '../export/report';
import { t } from '../i18n';
import { PLAIN, TASK_NAMES, plainTitle, same } from './read';
import type { BookCell, BookRow, BookSheet } from './read';

/** The first name of each language is the one we write. Where two columns of a sheet mean the same, the name that stands earlier here is the one. */
const HEADS = {
  /** Not written by us: the number of a milestone, or of its row. */
  code: { en: ['Code', 'ID', 'No.', '#', 'Number'], ru: ['Код', 'Шифр', '№', 'Номер', '№ п/п', 'п/п'] },
  title: { en: ['What will be ready', 'Milestone', 'Milestones', 'Checkpoint', 'Name', 'Title'], ru: ['Что будет готово', 'Контрольная точка', 'Контрольные точки', 'Веха', 'Вехи', 'Название', 'Наименование'] },
  due: {
    en: ['By what day', 'Due', 'Due date', 'Deadline', 'Finish', 'Finish date', 'End date', 'Target date', 'Date', 'Plan'],
    ru: ['К какому дню', 'Срок', 'Дедлайн', 'Окончание', 'Дата окончания', 'Срок окончания', 'Дата завершения', 'Срок сдачи', 'Дата сдачи', 'Срок выполнения', 'Срок исполнения', 'Плановая дата', 'Дата', 'План'],
  },
  pinned: { en: ['The date is pinned'], ru: ['Дата закреплена'] },
  reached: { en: ['Reached'], ru: ['Пройдена'] },
  cancelled: { en: ['Cancelled'], ru: ['Отменена'] },
} as const satisfies Record<string, { readonly en: readonly string[]; readonly ru: readonly string[] }>;
type Named = keyof typeof HEADS;
const head = (id: Named): string => t(HEADS[id].en[0], HEADS[id].ru[0]);
const MEANINGS: ReadonlyMap<string, readonly [id: Named, rank: number]> = new Map(
  Object.entries(HEADS).flatMap(([id, words]) => [words.en, words.ru].flatMap((names: readonly string[]) => names.map((name, rank) => [same(name), [id as Named, rank]] as const))),
);

/** The first of these words in the name of a sheet says what is on it: "Вехи проекта", "Вехи работ". "Работы по вехам" are works. */
const CALLED = /(?:^| )(?:(milestones?|checkpoints?|вех\S{0,3}|контрольн\S* точ\S*)|tasks?|issues?|works?|backlog|задач\S*|работ\S*|бэклог)(?= |$)/;
export const isOfMilestones = (sheet: string): boolean => CALLED.exec(same(sheet))?.[1] !== undefined;

// ---------------------------------------------------------------------------------------------- to a table

/** What each is called in a file. A card finds its own by the name, so the second of one name gets a number, and the one that goes on keeps the name. */
export function namesIn(milestones: readonly Milestone[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  for (const { id, title } of [...milestones.filter(goesOn), ...milestones.filter((m) => !goesOn(m))]) {
    let name = title;
    for (let n = 2; taken.has(plainTitle(name)); n += 1) name = `${title.slice(0, LIMITS.milestone - 6).trim()} (${n})`;
    taken.add(plainTitle(name));
    names.set(id, name);
  }
  return names;
}
export const MILESTONES = 'milestones';
export const TITLE = 'title';
/** With no milestones: the sheet to fill in. A column that would be empty all the way down is left out. `all`: those of the board, when only some are taken away. */
export function milestonesTable(milestones: readonly Milestone[], all = milestones): Table {
  const list = inOrder(milestones);
  const names = namesIn(all);
  const extra: readonly (readonly [Column, (m: Milestone) => string | null])[] = [
    [{ id: 'pinned', title: head('pinned'), kind: 'text' }, (m) => (m.pinned ? t('yes', 'да') : null)],
    [{ id: 'reached', title: head('reached'), kind: 'day' }, (m) => m.reached?.on ?? null],
    [{ id: 'cancelled', title: head('cancelled'), kind: 'day' }, (m) => m.cancelled?.at.slice(0, 10) ?? null],
  ];
  const used = extra.filter(([, of]) => list.some((m) => of(m) !== null));
  return {
    id: MILESTONES, title: t('Milestones', 'Контрольные точки'),
    columns: [{ id: TITLE, title: head('title'), kind: 'text', wide: 60 }, { id: 'due', title: head('due'), kind: 'day', wide: 16 }, ...used.map(([c]) => c)],
    rows: list.map((m) => [names.get(m.id) ?? m.title, m.due, ...used.map(([, of]) => of(m))]),
  };
}

// ---------------------------------------------------------------------------------------------- from a table

export interface FileMilestone {
  /** The row of the sheet, as Excel counts them. */
  readonly row: number;
  readonly title: string;
  /** What else the tasks may call it: "КТ1", its name without this number, or both of them. No other one on the sheet is called so. */
  readonly also: readonly string[];
  /** What stands there for the day, and the day itself; `null`: it is not one. */
  readonly typed: string;
  readonly due: string | null;
  /** There is a month only: Excel shows no day in this cell, and whoever typed it has named none. */
  readonly month?: true;
  /** Somebody counts on the date. */
  readonly pinned: boolean;
  /** By the file it is over. */
  readonly over: 'reached' | 'cancelled' | null;
}
export interface FileMilestones {
  readonly sheet: string;
  /** What the file calls the two columns. */
  readonly heads: { readonly title: string; readonly due: string };
  readonly list: readonly FileMilestone[];
}

/** A cell with a date is read as YYYY-MM-DD. A day typed as text is taken when there is no doubt: who knows which is the month in 03/04/2027. */
export function dayIn(text: string): string | null {
  const [, d = '', m = '', y] = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text) ?? [];
  const day = y === undefined ? text : `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isValidDate(day) ? day : null;
}

/** "нет", a dash, an unticked box of Excel: somebody has filled in the cell to say that there is nothing. */
export const isNo = (text: string): boolean => /^(?:|no|false|0|нет|ложь|[-\u2013\u2014]+)$/i.test(text.trim());
const isSign = (text: string): boolean => isNo(text) || /^(?:yes|true|1|да|истина|[+xх✓✔])$/i.test(text.trim());

/** The names of other programs for a task come after all of ours. */
const OF_TASKS = 100;
type Columns = ReadonlyMap<Named, readonly [i: number, name: string, rank: number]>;
/** What a row says as a heading. On a sheet of milestones what other programs call a task is the name of one, too. */
function columnsOf(sheet: BookSheet, at: number): Columns {
  const found = new Map<Named, readonly [number, string, number]>();
  for (const [i, { text }] of [...(sheet.rows[at]?.cells ?? [])].sort(([a], [b]) => a - b)) {
    const name = same(text);
    const last = TASK_NAMES.indexOf(name);
    const [id, rank] = MEANINGS.get(name) ?? (last < 0 ? [] : (['title', OF_TASKS + last] as const));
    if (id === undefined || rank === undefined || rank >= (found.get(id)?.[2] ?? Infinity)) continue;
    if (id === 'title' && isOfSigns(sheet, at, i)) continue;
    // Under "План" there can be money.
    if (id === 'due' && (name === 'план' || name === 'plan') && !textsUnder(sheet, at, i).some((x) => dayIn(x) !== null)) continue;
    found.set(id, [i, text.trim(), rank]);
  }
  return found;
}
const textsUnder = (sheet: BookSheet, at: number, column: number): string[] => sheet.rows.slice(at + 1).flatMap((r) => r.cells.get(column)?.text ?? []);
/** Nothing but "да" and "нет" under a heading: "Веха" says there which of the tasks is a milestone, as in MS Project. */
export const isOfSigns = (sheet: BookSheet, at: number, column: number): boolean => {
  const texts = textsUnder(sheet, at, column);
  return texts.length > 0 && texts.every(isSign);
};

/** "КТ1", "M-2", "Этап 3", "4". */
const NUMBER = /^(?=\D*\d)(?=.{1,20}$)\S+(?: \S+)?$/;
/** "КТ1. Проект согласован" is a number and a name. */
export function partsIn(title: string): readonly [number: string, name: string] {
  const [, number = '', name = ''] = /^(.+?)\. (.+)$/.exec(title) ?? [];
  return NUMBER.test(number) ? [number, name] : ['', title];
}

/** A sheet read as milestones. */
export interface DatedSheet {
  /** The name of the sheet says so, or the name of the column does, unlike "Название". */
  readonly isCalled: boolean;
  readonly isNamed: boolean;
  /** Where their names stand. */
  readonly column: number | undefined;
  /** `null`: the column of the names or of the days is missing. */
  readonly of: FileMilestones | null;
  /** Each milestone stands there once; half of the names or more are there already, so it is a list of something else. */
  readonly isOnce: boolean;
  readonly isRepeated: boolean;
  readonly missing: readonly string[];
  /** The names of the columns a milestone has no place for. */
  readonly own: readonly string[];
}
export function datesOn(sheet: BookSheet): DatedSheet {
  const isCalled = isOfMilestones(sheet.name);
  let [at, columns]: [number, Columns] = [0, new Map()];
  for (const i of sheet.rows.slice(0, 20).keys()) {
    const here = columnsOf(sheet, i);
    if (here.size > columns.size) [at, columns] = [i, here];
  }
  const [title, due] = [columns.get('title'), columns.get('due')];
  const isNamed = title !== undefined && title[2] < OF_TASKS && !PLAIN.has(same(title[1]));
  if (title === undefined || due === undefined) return { isCalled, isNamed, column: title?.[0], of: null, isOnce: false, isRepeated: false, missing: (['title', 'due'] as const).filter((id) => !columns.has(id)).map(head), own: [] };

  const rows = sheet.rows.slice(at + 1);
  const say = (r: BookRow | undefined, column: number | undefined): string => (r?.cells.get(column ?? -1)?.text ?? '').trim().split(/\s+/).join(' ');
  // One day for several milestones can be one merged cell.
  const dayOf = (r: BookRow): BookCell | undefined => r.cells.get(due[0]) ?? (r.cells.has(title[0]) ? r.above?.get(due[0]) : undefined);
  // A heading can have a second row: "План" and "Факт" under "Срок".
  const first = rows.findIndex((r) => say(r, title[0]) !== '' || /\d/.test(dayOf(r)?.text ?? ''));
  const [heading, body] = [[sheet.rows[at], ...rows.slice(0, Math.max(first, 0))], first < 0 ? [] : rows.slice(first).filter((r) => say(r, title[0]) !== '' || (dayOf(r)?.text ?? '').trim() !== '')];
  const names = body.map((r) => plainTitle(say(r, title[0])));
  const twins = names.length - new Set(names.filter(Boolean)).size;

  // Its number can stand beside, or under "Веха" itself, and then "Наименование" says what will be ready.
  const textsIn = (column: number | undefined): string[] => body.map((r) => say(r, column)).filter(Boolean);
  const areNumbers = (texts: readonly string[]): boolean => texts.every((x) => NUMBER.test(x));
  const beside = isNamed && twins === 0 && areNumbers(textsIn(title[0])) ? [...(sheet.rows[at]?.cells ?? [])].find(([i, { text }]) => i !== title[0] && PLAIN.has(same(text)))?.[0] : undefined;
  const code = beside !== undefined ? title[0] : columns.get('code')?.[0];
  const numbers = textsIn(code);
  const isNumbered = areNumbers(numbers) && new Set(numbers.map(plainTitle)).size === numbers.length;
  const read = body.map((r): FileMilestone => {
    const [number, name] = [isNumbered ? say(r, code) : '', say(r, beside ?? title[0])];
    // "3" is the number of a row, and "КТ3" is a part of the name, unless it is there already or there is no room for it.
    const both = `${number}. ${name}`;
    const whole = name === '' ? (beside === undefined ? '' : number) : /\p{L}/u.test(number) && !plainTitle(name).startsWith(plainTitle(number)) && both.length <= LIMITS.milestone ? both : name;
    const [own, rest] = partsIn(name);
    const also = [number, own, rest, number && rest && `${number}. ${rest}`].filter((x) => x !== '' && plainTitle(x) !== plainTitle(whole));
    const [cell, isSaid] = [dayOf(r), (id: Named): boolean => !isNo(say(r, columns.get(id)?.[0]))];
    const typed = (cell?.text ?? '').trim().split(/\s+/).join(' ');
    return {
      row: r.n, title: whole, also,
      typed: cell?.month ? typed.slice(0, 7) : typed, due: cell?.month ? null : dayIn(typed), ...(cell?.month ? { month: true } : {}), pinned: isSaid('pinned'), over: isSaid('reached') ? 'reached' : isSaid('cancelled') ? 'cancelled' : null,
    };
  });
  // What two of them are called says of neither which it is.
  const isOf = new Map<string, number>();
  for (const { title: whole, also } of read) for (const name of new Set([whole, ...also].map(plainTitle))) isOf.set(name, (isOf.get(name) ?? 0) + 1);
  const list = read.map((x) => ({ ...x, also: x.also.filter((name) => isOf.get(plainTitle(name)) === 1) }));

  const known = new Set([...columns].flatMap(([id, [i]]) => (id === 'code' ? [] : [i])).concat(beside ?? []));
  const own = [...new Set(body.flatMap((r) => [...r.cells.keys()]))].sort((a, b) => a - b).flatMap((i) => {
    const name = heading.map((r) => say(r, i)).find(Boolean);
    const [id] = MEANINGS.get(same(name ?? '')) ?? [];
    // The number of a row says nothing.
    const isSilent = known.has(i) || (id === 'code' && ((isNumbered && i === code) || textsIn(i).every((x) => /^[\d.]+$/.test(x)))) || (id === 'title' && isOfSigns(sheet, at, i));
    return name === undefined || isSilent ? [] : [name];
  });
  return { isCalled, isNamed, column: title[0], of: { sheet: sheet.name, heads: { title: title[1], due: due[1] }, list }, isOnce: twins === 0, isRepeated: names.length > 1 && twins * 2 >= names.length, missing: [], own };
}

export const firstOf = (all: readonly string[]): string => all.slice(0, 5).join(', ') + (all.length > 5 ? t(` and ${all.length - 5} more`, ` и ещё ${all.length - 5}`) : '');
export const namesOf = (names: readonly string[]): string => firstOf(names.map((x) => `"${x}"`));
