// Cards as a table of Excel, and back. The columns have the names of the workbook in docs/excel, so one reader takes the workbook, a table taken away
// from a board, and a table somebody made by hand: the columns are known by their names, in both languages and in any order. What a card has no
// place for goes into its record, so nothing that was typed is lost. A pure module with no I/O and no clock.
import { ACCEPTED_STAGES, DATA_CLASSES, LIMITS, STAGES, TRACKS, isReturn, isValidDate } from '../domain/board';
import type { Card, CardInput, Criterion, DataClassId, Milestone, StageId, TrackId } from '../domain/board';
import type { Cell, Column, Table } from '../export/report';
import { t } from '../i18n';
import { MILESTONES, TITLE, datesOn, firstOf, isNo, isOfSigns, milestonesTable, namesIn, namesOf } from './milestones';
import type { DatedSheet, FileMilestones } from './milestones';
import { PLAIN, TASK_NAMES, plainTitle, same } from './read';
import type { BookRow, BookSheet } from './read';

// ---------------------------------------------------------------------------------------------- the names of the columns

const day = (at: string): string => at.slice(0, 10);
const titleOf = (stage: string): string => STAGES.find((s) => s.id === stage)?.title ?? stage;

/** The first name of each language is the one we write. */
const HEADS = {
  number: { en: ['No.', '#', 'Number', 'ID'], ru: ['№', 'Номер'] },
  title: { en: ['What to do', 'Task', 'Title', 'Name', 'Card'], ru: ['Что сделать', 'Задача', 'Название', 'Карточка'] },
  doer: { en: ['Done by', 'Assignee'], ru: ['Кто делает', 'Исполнитель'] },
  criteria: { en: ['What we accept it by', 'Acceptance criteria', 'Criteria'], ru: ['По чему примем', 'Критерии приёмки', 'Критерии'] },
  check: { en: ['How we check', 'How to check'], ru: ['Как проверяем', 'Как проверить'] },
  section: { en: ['Section', 'Project', 'Epic'], ru: ['Раздел', 'Проект', 'Эпик'] },
  milestone: { en: ['Milestone', 'Checkpoint'], ru: ['Контрольная точка', 'Веха'] },
  stage: { en: ['Stage', 'Status'], ru: ['Стадия', 'Этап', 'Статус'] },
  checked: { en: ['Checked'], ru: ['Проверено'] },
  got: { en: ['What we got', 'Result'], ru: ['Что получили', 'Результат'] },
  owner: { en: ['Who accepts', 'Accepted by'], ru: ['Кто принимает', 'Принял'] },
  decision: { en: ['Decision before code'], ru: ['Решение до кода'] },
  kind: { en: ['Type'], ru: ['Тип'] },
  fixes: { en: ['Fixes'], ru: ['Исправляет'] },
  track: { en: ['Size'], ru: ['Размер'] },
  data: { en: ['Data', 'Data class'], ru: ['Данные', 'Класс данных'] },
  state: { en: ['State'], ru: ['Состояние'] },
  next: { en: ['What is next', 'Next'], ru: ['Что дальше'] },
  plan: { en: ['Planned spend', 'Plan'], ru: ['План расхода', 'План'] },
  hours: { en: ['Your hours'], ru: ['Ваши часы'] },
  estimate: { en: ['Estimate, tokens'], ru: ['Оценка, токенов'] },
  pulls: { en: ['Pull requests'], ru: ['Pull requests'] },
  source: { en: ['Source'], ru: ['Источник'] },
  created: { en: ['Created', 'Date'], ru: ['Заведена', 'Дата'] },
  changed: { en: ['Changed'], ru: ['Изменена'] },
  record: { en: ['Record', 'Description', 'Notes'], ru: ['Запись', 'Описание', 'Примечание'] },
  more: { en: ['Record, continued'], ru: ['Запись, продолжение'] },
} as const satisfies Record<string, { readonly en: readonly string[]; readonly ru: readonly string[] }>;
type Named = keyof typeof HEADS;
type Field = Named | `at ${StageId}`;
const head = (id: Named): string => t(HEADS[id].en[0], HEADS[id].ru[0]);
/** What a name can mean. "Plan" is a stage, and after it the planned spend. */
const MEANINGS: ReadonlyMap<string, readonly Field[]> = (() => {
  const all = new Map<string, Field[]>();
  const add = (name: string, field: Field) => all.set(same(name), [...(all.get(same(name)) ?? []), field]);
  for (const s of STAGES) add(s.title, `at ${s.id}`);
  for (const [id, { en, ru }] of Object.entries(HEADS)) for (const name of new Set<string>([...en, ...ru])) add(name, id as Named);
  return all;
})();

// Both languages, whatever the page speaks: a table taken away from a Russian board comes to an English one, and older Russian tables have the English words.
const TRACK_WORDS: Readonly<Record<string, TrackId>> = {
  trivial: 'trivial', мелкая: 'trivial', small: 'small', средняя: 'small', full: 'full', large: 'full', крупная: 'full',
};
const DATA_WORDS: Readonly<Record<string, DataClassId>> = {
  public: 'public', открытые: 'public', internal: 'internal', внутренние: 'internal', confidential: 'confidential', конфиденциальные: 'confidential',
  personal: 'personal', 'personal data': 'personal', персональные: 'personal', 'персональные данные': 'personal',
};
const STAGE_WORDS: Readonly<Record<string, StageId>> = Object.fromEntries(STAGES.map((s) => [same(s.title), s.id]));

// ---------------------------------------------------------------------------------------------- to a table

/** A cell of Excel holds 32,767 characters, and a record can be longer. */
const CELL = 32_000;

/** When the card came to its stages, up to the one where it stands: as in the workbook, the last date says where it is. */
function arrivals(card: Card): (string | null)[] {
  const now = STAGES.findIndex((s) => s.id === card.stage);
  return STAGES.map(({ id }, i) => {
    if (i > now) return null;
    const last = card.history.filter((h) => h.to === id).at(-1);
    return last ? day(last.at) : i === 0 || i === now ? day(card.created_at) : null;
  });
}

/** When it was made, to the second: with its number this is the card itself, whatever becomes of its title. A card can have an earlier day, from the file it came with. */
export const momentOf = (c: Card): string | null => (c.created_at.startsWith(`${c.date}T`) ? c.created_at.slice(0, 19) : null);

/** `milestones`: all those of the board, so that each is called the same as on their own sheet. Where there are none, nothing is said about them. */
export function cardsTable(cards: readonly Card[], milestones: readonly Milestone[] = []): Table {
  const names = namesIn(milestones);
  const dated = names.size > 0;
  const long = cards.some((c) => c.record.length > CELL);
  const text = (id: Named, wide?: number): Column => ({ id, title: head(id), kind: 'text', ...(wide ? { wide } : {}) });
  const columns: Column[] = [
    text('number', 8), text('title', 44), text('criteria', 52), text('section', 20), ...(dated ? [text('milestone', 28)] : []), text('stage', 11),
    ...STAGES.map((s): Column => ({ id: `at_${s.id}`, title: s.title, kind: 'day' })),
    text('checked', 12), text('got', 36), text('owner', 16), text('fixes', 11), text('track', 9), text('data', 18), text('state', 36), text('next', 36),
    { id: 'estimate', title: head('estimate'), kind: 'count' }, text('pulls', 12), text('source', 18),
    { id: 'created', title: head('created'), kind: 'day' }, { id: 'changed', title: head('changed'), kind: 'day' },
    // Not in lines: a record of three pages would make the row as high as the screen.
    text('record'), ...(long ? [text('more')] : []),
  ];
  const rows = cards.map((c): Cell[] => [
    c.id, c.title, c.criteria.map((x) => x.text).join('\n'), c.section, ...(dated ? [names.get(c.milestone ?? '') ?? null] : []), titleOf(c.stage),
    ...arrivals(c),
    c.criteria.length === 0 ? null : t(`${c.criteria.filter((x) => x.done).length} of ${c.criteria.length}`, `${c.criteria.filter((x) => x.done).length} из ${c.criteria.length}`),
    c.criteria.flatMap((x, i) => (x.result ? [`${i + 1}. ${x.result}`] : [])).join('\n'), c.ok_owner, c.fixes ?? null,
    TRACKS.find((x) => x.id === c.track)?.title ?? c.track, DATA_CLASSES.find((x) => x.id === c.data_class)?.title ?? c.data_class, c.state, c.next,
    c.estimate_tokens ?? null, (c.pull_requests ?? []).join(', '), c.source ? `${c.source.system}: ${c.source.ref}` : null, momentOf(c) ?? c.date, day(c.updated_at),
    c.record.slice(0, CELL), ...(long ? [c.record.slice(CELL)] : []),
  ]);
  return { id: 'cards', title: t('Tasks', 'Задачи'), columns, rows };
}

const WHY_BACK = ['Why it was sent back', 'Почему вернули'] as const;
const HOW_TO_FILL = ['How to fill it in', 'Как заполнить'] as const;
/** Every time work came back, the latest first. */
export function returnsTable(cards: readonly Card[]): Table {
  const columns: Column[] = [
    { id: 'number', title: head('number'), kind: 'text', wide: 8 }, { id: 'title', title: t('Task', 'Задача'), kind: 'text', wide: 44 }, { id: 'day', title: t('Date', 'Дата'), kind: 'day' },
    { id: 'from', title: t('From', 'Откуда'), kind: 'text' }, { id: 'to', title: t('To', 'Куда'), kind: 'text' }, { id: 'reason', title: t(...WHY_BACK), kind: 'text', wide: 70 },
  ];
  const back = cards.flatMap((c) => c.history.filter((h) => isReturn(h.from, h.to)).map((h) => ({ c, h }))).sort((a, b) => b.h.at.localeCompare(a.h.at));
  return { id: 'returns', title: t('Sent back', 'Возвраты'), columns, rows: back.map(({ c, h }): Cell[] => [c.id, c.title, day(h.at), titleOf(h.from), titleOf(h.to), h.reason ?? null]) };
}

/** An empty table to fill in, an empty sheet for the dates, and one that says what goes where. */
export function blankTables(): Table[] {
  const open = STAGES.filter((s) => !ACCEPTED_STAGES.includes(s.id)).map((s) => s.title);
  const dates = milestonesTable([]);
  const about: readonly (readonly [id: Named, wide: number, words: string, choices?: Column['choices']])[] = [
    ['title', 44, t('The task in one line. The only column that must be filled in.', 'Задача одной строкой. Только эта колонка обязательна.')],
    ['criteria', 52, t('How you will know it is done. Every criterion on a line of its own: Alt+Enter.', 'По чему видно, что сделано. Каждый критерий с новой строки: Alt+Enter.')],
    ['check', 40, t('How to check it. Goes into the description of the card.', 'Как это проверить. Попадёт в описание карточки.')],
    ['section', 20, t(`A short topic that gathers cards, up to ${LIMITS.newSection} characters.`, `Короткая тема, которая собирает карточки, до ${LIMITS.newSection} знаков.`)],
    ['milestone', 30, t(`What this task is needed for: a name from the sheet "${dates.title}", or one that is on the board. Can be left empty.`, `Для чего нужна эта задача: название с листа "${dates.title}" или точка, которая уже есть на доске. Можно не заполнять.`), { table: MILESTONES, column: TITLE }],
    ['stage', 12, t('Where the work stands. Empty: Inbox. Accepted work is not imported: a person accepts it on the board.', 'Где сейчас работа. Пусто - Inbox. Принятое не загружается: принимает человек на доске.'), open],
    ['track', 10, t('How big it is. Empty: Small.', 'Насколько большая. Пусто - средняя.'), TRACKS.map((x) => x.title)],
    ['data', 20, t('What data it touches. Empty: Internal.', 'Какие данные затрагивает. Пусто - внутренние.'), DATA_CLASSES.map((x) => x.title)],
    ['owner', 18, t('Who will accept the work.', 'Кто примет работу.')],
    ['next', 36, t('The next step.', 'Следующий шаг.')],
    ['record', 60, t('Everything else about the task.', 'Всё остальное о задаче.')],
  ];
  return [
    { id: 'cards', title: t('Tasks', 'Задачи'), columns: about.map(([id, wide, , choices]) => ({ id, title: head(id), kind: 'text', wide, ...(choices ? { choices } : {}) })), rows: [] },
    dates,
    {
      id: 'about', title: t(...HOW_TO_FILL),
      columns: [{ id: 'column', title: t('Column', 'Колонка'), kind: 'text', wide: 26 }, { id: 'about', title: t('What to write', 'Что писать'), kind: 'text', wide: 90 }],
      rows: [
        ...about.map(([id, , words]): Cell[] => [head(id), words]),
        [t('Your own columns', 'Свои колонки'), t('You can add any to the tasks. They go into the description of the card, with their names.', 'К задачам можно добавить любые. Они попадут в описание карточки вместе с названием.')],
        [t(`The sheet "${dates.title}"`, `Лист "${dates.title}"`), t('What will be ready and by what day, such as 2027-01-15. If you need no dates, leave it empty.', 'Что будет готово и к какому дню, например 15.01.2027. Даты не нужны - оставьте лист пустым.')],
      ],
    },
  ];
}

// ---------------------------------------------------------------------------------------------- from a table

export interface FileCard {
  /** The row of the sheet, as Excel counts them. */
  readonly row: number;
  /** What the file calls it: "14", "K-014", or nothing. */
  readonly number: string;
  /** When it was made on the board it was taken away from, to the second. */
  readonly made?: string;
  /** Its source as it was before 0.13.0: then the sheet was not named in it. */
  readonly alone?: string;
  readonly fields: CardInput & { readonly title: string };
  /** Where the work stands by the file. */
  readonly stage: StageId;
  /** The number of the task this one fixes, as the file says it. */
  readonly fixes: string;
  /**
   * What it is needed for, by the file; `null`: nothing is written there, `undefined`: the file has no such column. When the board has no such milestone,
   * the record says it (`record`), so nothing that was typed is lost.
   */
  readonly milestone?: { readonly name: string; readonly record: string } | null;
}
export interface FileCards {
  readonly sheet: string;
  readonly cards: readonly FileCard[];
  /** What the file calls the column of a field. */
  readonly heads: ReadonlyMap<keyof CardInput, string>;
  readonly milestones: FileMilestones | null;
  /** What was not read, in words. */
  readonly unread: readonly string[];
  /** The sheets that can be read as tasks and as milestones. Empty: there is nothing to choose from. */
  readonly choice: { readonly tasks: readonly string[]; readonly dates: readonly string[] };
}
/** What a person says of the sheets, by their names; `null`: of none. */
export interface ChosenSheets {
  readonly tasks?: string | null;
  readonly dates?: string | null;
}

/** More than anybody looks through. */
const MOST_ROWS = 2000;
/** A formula is a count of what was typed elsewhere; in these columns it is still the text of the task. */
const COUNTED: ReadonlySet<Field> = new Set(['number', 'title', 'criteria', 'section', 'milestone', 'stage']);
/** Which column a field of the card comes from. */
const COLUMN: Readonly<Record<keyof CardInput, Named>> = {
  title: 'title', criteria: 'criteria', section: 'section', milestone: 'milestone', stage: 'stage', fixes: 'fixes', track: 'track', data_class: 'data', ok_owner: 'owner',
  state: 'state', next: 'next', estimate_tokens: 'estimate', pull_requests: 'pulls', source: 'source', date: 'created', record: 'record',
};

interface Found {
  readonly sheet: BookSheet;
  readonly at: number;
  readonly fields: ReadonlyMap<Field, number>;
  /** The columns we do not know, with the names they have. */
  readonly own: readonly (readonly [number, string])[];
  /** Whose name the column of the tasks has: one of ours, one of another program, or "Наименование", which can be of anything. */
  readonly by: (typeof WHOSE)[number];
}
/** From the surest one down. */
const WHOSE = ['us', 'others', 'anybody'] as const;
function headsIn(sheet: BookSheet, at: number, isOurs: boolean): Found {
  const fields = new Map<Field, number>();
  const own: [number, string][] = [];
  const cells = [...(sheet.rows[at]?.cells ?? [])].sort(([a], [b]) => a - b);
  const title = isOurs ? undefined : TASK_NAMES.flatMap((name) => cells.find(([, c]) => same(c.text) === name)?.[0] ?? [])[0];
  for (const [i, cell] of cells) {
    const field = i === title ? 'title' : (MEANINGS.get(same(cell.text)) ?? []).find((f) => !fields.has(f));
    if (field && !(field === 'milestone' && isOfSigns(sheet, at, i))) fields.set(field, i);
    // Heads that are counted are months of a budget and the like.
    else if (!cell.counted) own.push([i, cell.text.trim()]);
  }
  const said = same(sheet.rows[at]?.cells.get(title ?? -1)?.text ?? '');
  return { sheet, at, fields, own, by: isOurs ? 'us' : PLAIN.has(said) ? 'anybody' : 'others' };
}
const isFilled = ({ sheet, at, fields }: Found): boolean => sheet.rows.slice(at + 1).some((r) => r.cells.has(fields.get('title') ?? -1));
/** The one that is worth the most, and of equal ones the first. */
const best = <T>(all: readonly T[], worth: (x: T) => number): T | undefined => all.reduce<T | undefined>((a, b) => (a === undefined || worth(b) > worth(a) ? b : a), undefined);
const known = ({ fields }: Found): number => fields.size - (fields.has('milestone') ? 1 : 0);
/** The tasks of a sheet. The names of other programs are looked for where there is none of ours: what was read before is read the same. */
function tasksOn(sheet: BookSheet): Found | undefined {
  const table = (isOurs: boolean): Found | undefined => best(sheet.rows.slice(0, 20).map((_, at) => headsIn(sheet, at, isOurs)).filter((x) => x.fields.has('title')), (x) => known(x) + (x.fields.has('milestone') ? 0.5 : 0));
  return table(true) ?? table(false);
}

/** A column "Веха" with nothing but "1" says yes, unless a milestone of the file has this number and no task says no. */
function withNumbers(found: Found, milestones: FileMilestones | null): Found {
  const column = found.own.find(([, name]) => MEANINGS.get(same(name))?.includes('milestone'));
  const texts = column ? found.sheet.rows.slice(found.at + 1).flatMap((r) => r.cells.get(column[0])?.text ?? []) : [];
  const names = new Set(milestones?.list.flatMap((m) => m.also.map(plainTitle)));
  if (!column || texts.some(isNo) || !texts.some((x) => names.has(plainTitle(x)))) return found;
  return { ...found, fields: new Map([...found.fields, ['milestone', column[0]]]), own: found.own.filter((x) => x !== column) };
}

/** One sheet, and what could be read from it. */
interface Leaf {
  readonly name: string;
  /** How many rows have something in them. */
  readonly rows: number;
  readonly tasks: Found | undefined;
  readonly dates: DatedSheet;
  /** The milestones have a column of their own beside the tasks. */
  readonly isBeside: boolean;
}
function leafOf(sheet: BookSheet): Leaf {
  const [tasks, dates] = [tasksOn(sheet), datesOn(sheet)];
  return { name: sheet.name, rows: sheet.rows.filter((r) => r.cells.size > 0).length, tasks, dates, isBeside: tasks !== undefined && dates.column !== undefined && dates.column !== tasks.fields.get('title') };
}
const listOf = (x: Leaf): FileMilestones['list'] => x.dates.of?.list ?? [];
/**
 * It holds milestones, and nobody has to be asked: the sheet is called so, or its column is and there are no tasks. In a log, and beside the tasks they are
 * for, milestones stand again and again.
 */
function isOfDates({ tasks, dates, isBeside }: Leaf): boolean {
  if (dates.of === null) return false;
  if (tasks === undefined) return dates.isCalled || (dates.isNamed && dates.of.list.length > 0 && dates.isOnce);
  return dates.isCalled && (!isBeside || dates.isOnce);
}
/** A name, a day and hardly anything else: a list of milestones looks the same. */
const LITTLE: ReadonlySet<Field> = new Set(['number', 'title', 'created', 'owner', 'record']);
const isPlain = ({ tasks, dates }: Leaf): boolean => PLAIN.has(same(dates.of?.heads.title ?? '')) && [...(tasks?.fields.keys() ?? [])].every((x) => LITTLE.has(x));
/** Of these sheets the one with the tasks: by the name of their column, then the one that says the most about a card, then the first. */
function tasksOf(from: readonly Leaf[]): Leaf | undefined {
  const all = from.flatMap((x) => (x.tasks && !isOfDates(x) ? [{ x, tasks: x.tasks }] : []));
  const filled = all.filter(({ tasks }) => isFilled(tasks));
  const pool = [filled.filter(({ x }) => !x.dates.isCalled || x.isBeside), filled, all].find((some) => some.length > 0) ?? [];
  return WHOSE.map((by) => best(pool.filter(({ tasks }) => tasks.by === by), ({ tasks }) => known(tasks))?.x).find((x) => x !== undefined);
}
/** Of these sheets the one with the milestones: it is filled in, the tasks name them, it is called so. */
function datesOf(from: readonly Leaf[], main: Leaf | undefined): Leaf | undefined {
  const names = main?.tasks ? milestonesOf(main.tasks) : new Set<string>();
  const isNamed = (x: Leaf): boolean => listOf(x).some((m) => [m.title, ...m.also].some((name) => names.has(plainTitle(name))));
  return best(from.filter(isOfDates), (x) => (listOf(x).length > 0 ? 4 : 0) + (isNamed(x) ? 2 : 0) + (x.dates.isCalled ? 1 : 0));
}

interface Sorted extends Pick<FileCards, 'unread' | 'choice'> {
  readonly main: Leaf | undefined;
  readonly dated: Leaf | undefined;
  /** These are the tasks that are read when nobody says anything. */
  readonly isFirst: boolean;
}
/** Which sheet is read as tasks and which as milestones, unless a person says otherwise. */
function sorted(sheets: readonly BookSheet[], chosen: ChosenSheets): Sorted {
  const all = sheets.map(leafOf);
  const first = tasksOf(all);
  // In a file without tasks a list of milestones that looks odd is still the best there is.
  const second = datesOf(all.filter((x) => x !== first), first) ?? (first ? undefined : all.find((x) => listOf(x).length > 0));

  // What a person can choose from, whatever they have chosen. Where every sheet that can be read is read, there is nothing to ask.
  const asTasks = all.filter((x) => x.tasks && isFilled(x.tasks));
  const asDates = all.filter((x) => listOf(x).length > 0 && (x.dates.isCalled || (x.isBeside ? x.dates.isOnce : !x.dates.isRepeated)));
  const isInDoubt = [...asTasks, ...asDates].some((x) => (x === first ? !second && asDates.includes(x) && (x.isBeside ? x.dates.isNamed : isPlain(x)) : x !== second || (!first && asTasks.includes(x))));
  const choice = { tasks: isInDoubt ? asTasks.map((x) => x.name) : [], dates: isInDoubt ? asDates.map((x) => x.name) : [] };

  const main = chosen.tasks === null ? undefined : (asTasks.find((x) => x.name === chosen.tasks) ?? tasksOf(all.filter((x) => x.name !== chosen.dates)));
  const others = all.filter((x) => x !== main);
  const dated = chosen.dates === null ? undefined : (asDates.find((x) => x !== main && x.name === chosen.dates) ?? (main === first ? second : datesOf(others, main)));

  const isShort = (x: Leaf): boolean => x.dates.isCalled && x.dates.of === null;
  const left = all.filter((x) => x.rows > 1 && x !== main && x !== dated);
  const unread = [
    ...(first === undefined && left.some((x) => x.tasks === undefined && x.dates.of === null) ? [t(`No tasks were found: they are known by the column "${HEADS.title.en[0]}".`, `Задач не нашлось: они узнаются по колонке "${HEADS.title.ru[0]}".`)] : []),
    ...(left.some((x) => !isShort(x)) ? [t(`Sheets that are not read: ${namesOf(left.filter((x) => !isShort(x)).map((x) => x.name))}.`, `Не прочитаны листы: ${namesOf(left.filter((x) => !isShort(x)).map((x) => x.name))}.`)] : []),
    // There can still be tasks on it.
    ...all.filter((x) => x.rows > 1 && isShort(x)).map((x) => t(`No milestones were read from the sheet "${x.name}", a column is missing: ${namesOf(x.dates.missing)}.`, `С листа "${x.name}" точки не прочитаны, не хватает колонок: ${namesOf(x.dates.missing)}.`)),
    ...(dated && dated.dates.own.length > 0 ? [t(`A milestone has a name and a day. Not read: ${namesOf(dated.dates.own)}.`, `У точки есть название и день. Не прочитано: ${namesOf(dated.dates.own)}.`)] : []),
  ];
  return { main, dated, isFirst: main === first, choice, unread };
}
/** What the tasks of a table call their milestones. */
function milestonesOf({ sheet, at, fields }: Found): ReadonlySet<string> {
  const column = fields.get('milestone');
  return new Set(column === undefined ? [] : sheet.rows.slice(at + 1).flatMap((r) => plainTitle(r.cells.get(column)?.text ?? '') || []));
}

/** Our own books say more than the tasks: what is counted from them, what came back, and how to fill the table in. */
const WORKBOOKS = [['Board', 'Tasks', 'Returns', 'Analytics', 'Changes', 'Rules', 'Lists'], ['Доска', 'Задачи', 'Возвраты', 'Аналитика', 'Изменения', 'Правила', 'Списки']] as const;
function withoutOurs(sheets: readonly BookSheet[]): BookSheet[] {
  const names = new Set(sheets.map((s) => s.name));
  const aside = new Set<string>([...HOW_TO_FILL, ...WORKBOOKS.filter((book) => book.every((x) => names.has(x))).flatMap((book) => book.filter((x) => x !== book[1]))]);
  const isBack = (s: BookSheet): boolean => [...(s.rows[0]?.cells.values() ?? [])].some((c) => (WHY_BACK as readonly string[]).includes(c.text));
  return sheets.filter((s) => !aside.has(s.name) && !isBack(s));
}

const criteriaOf = (text: string): Criterion[] => text.split('\n').map((x) => x.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s+/, '').replace(/^\s*\[[ xX]\]\s*/, '').trim()).filter(Boolean).map((x) => ({ text: x, done: false }));

/** `file`: the name of the file without its ending; a card remembers where it came from. */
export function cardsOf(sheets: readonly BookSheet[], file: string, chosen: ChosenSheets = {}): FileCards {
  const { main, dated, isFirst, choice, unread } = sorted(withoutOurs(sheets), chosen);
  const milestones = dated?.dates.of ?? null;
  const found = main?.tasks && withNumbers(main.tasks, milestones);
  const many = milestones?.list.length ?? 0;
  if (many > LIMITS.milestonesKept) throw new Error(t(`There are more than ${LIMITS.milestonesKept} milestones on the sheet "${milestones?.sheet}". Divide it.`, `На листе "${milestones?.sheet}" больше ${LIMITS.milestonesKept} контрольных точек. Разделите его.`));
  // A plan can begin with its dates, and a person can say that they want no tasks.
  if (!found && (many > 0 || chosen.tasks !== undefined || chosen.dates !== undefined)) return { sheet: '', cards: [], heads: new Map(), milestones, unread, choice };
  if (!found) throw new Error([t(`There is no table with the column "${HEADS.title.en[0]}" in this file. Take the empty table and fill it in.`, `В файле нет таблицы с колонкой "${HEADS.title.ru[0]}". Возьмите пустую таблицу и заполните её.`), ...unread].join(' '));
  const { sheet, at, fields, own } = found;
  const rows = sheet.rows.slice(at + 1);
  // Rows folded under a heading: the heading is the section, and what stands outside are totals.
  const folded = rows.some((r) => r.level > 0);
  const cards: FileCard[] = [];
  const nameless: number[] = [];
  let section = '';
  rows.forEach((r, i) => {
    const say = (field: Field): string => {
      const cell = r.cells.get(fields.get(field) ?? -1);
      return cell && (!cell.counted || COUNTED.has(field)) ? cell.text.trim() : '';
    };
    const title = say('title').split(/\s+/).join(' ');
    if (folded && r.level === 0) {
      section = (rows[i + 1]?.level ?? 0) > 0 ? title : '';
      return;
    }
    if (title !== '') cards.push(cardOf(r, say, title, section));
    // The heading can have a second row, and a theme or a milestone alone is a heading of the rows under it.
    else if (cards.length > 0 || [...r.cells.values()].some((c) => /\d/.test(c.text))) {
      if ([...r.cells].some(([i, c]) => !c.counted && !(['number', 'section', 'milestone'] as const).some((field) => fields.get(field) === i))) nameless.push(r.n);
    }
  });
  if (cards.length === 0 && many === 0) throw new Error([t(`There are no tasks on the sheet "${sheet.name}".`, `На листе "${sheet.name}" нет задач.`), ...unread].join(' '));
  if (cards.length > MOST_ROWS) throw new Error(t(`There are more than ${MOST_ROWS} tasks on the sheet "${sheet.name}". Divide it.`, `На листе "${sheet.name}" больше ${MOST_ROWS} задач. Разделите его.`));
  const heads = new Map(Object.entries(COLUMN).flatMap(([field, column]) => (fields.has(column) ? [[field as keyof CardInput, sheet.rows[at]?.cells.get(fields.get(column) as number)?.text.trim() ?? ''] as const] : [])));
  const left = nameless.length === 0 ? [] : [t(`Rows without a task are left out: ${firstOf(nameless.map(String))}.`, `Пропущены строки без названия задачи: ${firstOf(nameless.map(String))}.`)];
  return { sheet: sheet.name, cards, heads, milestones, unread: [...unread, ...left], choice };

  function cardOf(r: BookRow, say: (field: Field) => string, title: string, group: string): FileCard {
    const [number, track, data, stageSaid] = [say('number'), TRACK_WORDS[same(say('track'))], DATA_WORDS[same(say('data'))], say('stage')];
    const reached = STAGES.filter((s) => say(`at ${s.id}`) !== '').at(-1);
    const stage = STAGE_WORDS[same(stageSaid)] ?? reached?.id ?? 'inbox';
    const estimate = Number(say('estimate'));
    const from = /^([^:]+):\s*(.+)$/.exec(say('source'));
    // What the card has no place for, under the names people know.
    const line = (field: Named, taken = false): string[] => (say(field) === '' || taken ? [] : [`- ${head(field)}: ${say(field).split(/\s+/).join(' ')}`]);
    const rest = [
      ...line('doer'), ...line('stage', STAGE_WORDS[same(stageSaid)] !== undefined), ...line('decision'), ...line('kind'), ...line('track', track !== undefined), ...line('data', data !== undefined),
      ...line('plan'), ...line('hours'), ...line('estimate', Number.isInteger(estimate)), ...line('pulls'), ...line('source', from !== null),
      ...own.flatMap(([i, name]) => {
        const cell = r.cells.get(i);
        // A sum is counted from what stands elsewhere. A day is the plan itself: the finish is "=D2+14".
        return cell && (!cell.counted || isValidDate(cell.text)) ? [`- ${name}: ${cell.text.trim().split(/\s+/).join(' ')}`] : [];
      }),
    ];
    const got = say('got');
    // Cut in two when it was taken away, so put together as it is.
    const whole = (['record', 'more'] as const).map((f) => r.cells.get(fields.get(f) ?? -1)?.text ?? '').join('').trim();
    const recordWith = (aside: readonly string[]): string => [
      whole,
      say('check') && `**${t('How to check', 'Как проверить')}.** ${say('check')}`,
      got && `**${head('got')}.**\n${got.split('\n').map((x) => `- ${x.replace(/^\d+\.\s+/, '')}`).join('\n')}`,
      aside.length > 0 && `**${t('From the file', 'Из файла')}.**\n${aside.join('\n')}`,
    ].filter(Boolean).join('\n\n');
    // Over several tasks it can be one merged cell. "нет" is no name of a milestone.
    const typed = (say('milestone') || (r.above?.get(fields.get('milestone') ?? -1)?.text ?? '')).trim().split(/\s+/).join(' ');
    const milestone = isNo(typed) ? '' : typed;
    const named = `- ${sheet.rows[at]?.cells.get(fields.get('milestone') ?? -1)?.text.trim() ?? head('milestone')}: ${typed}`;
    const record = recordWith(typed !== '' && milestone === '' ? [...rest, named] : rest);
    const born = [say('created'), say('at inbox')].find((x) => /^\d{4}-\d\d-\d\d$/.test(x));
    // On every sheet of a file the numbers can begin with 1.
    const room = number === '' ? 0 : LIMITS.sourceField - number.length - 2;
    const [system, ref] = from ? [from[1] ?? '', from[2] ?? ''] : [file.trim().slice(0, LIMITS.sourceField), room > 0 ? `${sheet.name.slice(0, room)}, ${number}` : number];
    const time = r.cells.get(fields.get('created') ?? -1)?.time;
    const theme = say('section') || group;
    return {
      row: r.n,
      number,
      ...(born && time ? { made: `${born}T${time}` } : {}),
      ...(isFirst && room > 0 && !from ? { alone: number } : {}),
      stage,
      fixes: say('fixes'),
      ...(fields.has('milestone') ? { milestone: milestone === '' ? null : { name: milestone, record: recordWith([...rest, named]) } } : {}),
      fields: {
        title,
        criteria: criteriaOf(say('criteria')),
        ...(theme ? { section: theme.split(/\s+/).join(' ') } : {}),
        ...(track ? { track } : {}),
        ...(data ? { data_class: data } : {}),
        ...(say('owner') ? { ok_owner: say('owner') } : {}),
        ...(say('state') ? { state: say('state') } : {}),
        ...(say('next') ? { next: say('next') } : {}),
        ...(estimate > 0 && Number.isInteger(estimate) ? { estimate_tokens: estimate } : {}),
        ...(born ? { date: born } : {}),
        ...(system && ref ? { source: { system, ref } } : {}),
        ...(record ? { record } : {}),
      },
    };
  }
}

/** "14", "K-14" and "K-014" are one number in a file. */
export const numberIn = (x: string): string => x.trim().toUpperCase().replace(/^(?:K-)?0*(?=\d)/, '');
