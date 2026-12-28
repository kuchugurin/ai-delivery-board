// What will become of the milestones and the cards of a file on this board, told before anything is written: which are there already, where each will stand and
// what the rules refuse. The rules are asked on a copy, one after another, so the board later says the same. A pure module with no I/O and no clock.
import { ACCEPTED_STAGES, HUMAN_GATE, LIMITS, Refusal, goesOn, importCards, milestoneOf, moveCard } from '../domain/board';
import type { Board, Card, CardInput, Milestone, StageId } from '../domain/board';
import { changeTimeline } from '../domain/timeline';
import type { ImportedMilestone, PlannedCard } from '../domain/timeline';
import { t } from '../i18n';
import { momentOf, numberIn } from './cards';
import type { FileCard, FileCards } from './cards';
import { namesIn, partsIn } from './milestones';
import type { FileMilestone, FileMilestones } from './milestones';
import { plainTitle } from './read';

/** For every card of the file: the one that is here already. It came from the same line of the same file, or it is called the same. */
export function already(board: Board, cards: readonly FileCard[]): ReadonlyMap<number, string> {
  const all: readonly Card[] = [...board.cards, ...board.archive, ...board.trash];
  const titles = new Map(all.map((c) => [plainTitle(c.title), c.id]));
  const sources = new Map(all.flatMap((c) => (c.source ? [[`${c.source.system}\n${c.source.ref}`, c.id]] : [])));
  // A table taken away from this very board: the number and the moment agree, and the title may have changed since. One that was taken away before 0.13.0 has
  // the day alone.
  const numbers = new Map(all.flatMap((c) => [[`${c.id} ${c.date}`, c.id], [`${c.id} ${momentOf(c)}`, c.id]]));
  const found = new Map<number, string>();
  for (const { row, number, made, alone, fields: { title, source, date = '' } } of cards) {
    const bySource = source && (sources.get(`${source.system}\n${source.ref}`) ?? (alone === undefined ? undefined : sources.get(`${source.system}\n${alone}`)));
    const id = titles.get(plainTitle(title)) ?? bySource ?? numbers.get(`${number} ${made ?? date}`);
    if (id) found.set(row, id);
  }
  return found;
}
export const isAcceptedIn = (card: FileCard): boolean => ACCEPTED_STAGES.includes(card.stage);

/** By what only one of them is called. */
function byOnly<T>(all: readonly T[], called: (x: T) => readonly string[]): ReadonlyMap<string, T> {
  const found = new Map<string, readonly T[]>();
  for (const x of all) for (const name of new Set(called(x).filter(Boolean).map(plainTitle))) found.set(name, [...(found.get(name) ?? []), x]);
  return new Map([...found].flatMap(([name, [x, ...more]]) => (x === undefined || more.length > 0 ? [] : [[name, x] as const])));
}
/** The names the milestones of the board have in a file: a table taken away from this very board finds each of them again. */
function calledOn(board: Board): readonly (readonly [Milestone, string])[] {
  const all = board.timeline?.milestones ?? [];
  const names = namesIn(all);
  return all.map((m) => [m, names.get(m.id) ?? m.title]);
}
/** "2", "КТ2" and "M-2" are places in a list, and "Этап 2" is not: "Этап 1. Сдача" and "Этап 2. Сдача" are two. */
const PLACE = /^\p{L}{0,2}[ -]?\d[\d.]*$/u;
function nameIn(title: string): string {
  const [number, name] = partsIn(title);
  return plainTitle(PLACE.test(number) ? name : title);
}
export interface KnownMilestone {
  readonly milestone: Milestone;
  /** By its whole name. Otherwise only the number is another one: a plan gets new numbers when something has come in between. */
  readonly isSame: boolean;
}
/** The milestones of the file that are on the board already. One that goes on stays as it is, whatever the file says. */
export function alreadyDated(board: Board, list: readonly FileMilestone[]): ReadonlyMap<number, KnownMilestone> {
  const all = calledOn(board);
  const whole = new Map(all.map(([m, name]) => [plainTitle(name), m]));
  const [open, over] = [true, false].map((is) => byOnly(all.filter(([m]) => goesOn(m) === is), ([, name]) => [nameIn(name)]));
  const once = byOnly(list, (x) => [nameIn(x.title)]);
  return new Map(list.flatMap((x): [number, KnownMilestone][] => {
    const [same, name] = [whole.get(plainTitle(x.title)), nameIn(x.title)];
    const milestone = same ?? (once.has(name) ? (open?.get(name) ?? over?.get(name))?.[0] : undefined);
    return milestone ? [[x.row, { milestone, isSame: same !== undefined }]] : [];
  }));
}

/** What the board cannot take as the file says it. While a ticked row has one, nothing is brought. */
export interface Mistake {
  readonly on: 'milestones' | 'cards';
  readonly row: number;
  readonly field: keyof CardInput | 'due' | undefined;
  readonly why: string;
}
/** Where it is, as somebody looks for it in Excel. */
export function mistakeWords({ sheet, heads, milestones }: Pick<FileCards, 'sheet' | 'heads' | 'milestones'>, { on, row, field, why }: Mistake): string {
  const [name, column] = on === 'milestones' ? [milestones?.sheet ?? '', field === undefined ? undefined : milestones?.heads[field === 'due' ? 'due' : 'title']] : [sheet, field === undefined || field === 'due' ? undefined : heads.get(field)];
  return `${t(`Sheet "${name}", row ${row}`, `Лист "${name}", строка ${row}`)}${column ? `, "${column}"` : ''}: ${why}`;
}

export interface Step {
  /** The number it will get; `null`: it cannot be brought. */
  readonly id: string | null;
  readonly stage: StageId;
  /** Why it cannot be brought, or why it will not stand where the file says. */
  readonly why: string | null;
  /** The name of the milestone it comes into. */
  readonly milestone?: string;
}
export interface Plan {
  readonly steps: ReadonlyMap<number, Step>;
  /** What goes to the board, in the order of the file. */
  readonly send: readonly PlannedCard[];
  readonly dates: readonly ImportedMilestone[];
  readonly mistakes: readonly Mistake[];
}

/** Which field the rules refuse: each is tried by itself. */
const wrongIn = (board: Board, fields: CardInput, now: string): keyof CardInput | undefined =>
  (Object.keys(fields) as (keyof CardInput)[]).find((k) => {
    try {
      importCards({ ...board, cards: [...board.cards] }, [{ title: 'x', [k]: fields[k] }], now, HUMAN_GATE);
      return false;
    } catch (e) {
      if (e instanceof Refusal) return true;
      throw e;
    }
  });

/** The milestones of a file, and the rows of them a person has ticked; `chosen: null`: this person sets no milestones, and brings the cards alone. */
interface Dated {
  readonly file: FileMilestones;
  readonly chosen: ReadonlySet<number> | null;
}
/** `chosen`: the rows of the file a person has ticked. `dated: null`: the file has no sheet of milestones. */
export function planOf(board: Board, cards: readonly FileCard[], chosen: ReadonlySet<number>, now: string, dated: Dated | null = null): Plan {
  const copy = structuredClone(board);
  const mistakes: Mistake[] = [];

  // The milestones first: a card can be in one of them.
  const list = dated?.file.list ?? [];
  const there = alreadyDated(board, list);
  const dates: ImportedMilestone[] = [];
  /** What a card can come into, by the names of the file. `place`: it comes from the file too, and the board gives out its number. */
  const open = new Map<string, { readonly id: string; readonly place?: number }>();
  const rows = new Map<string, number>();
  for (const { row, title, typed, due, month, pinned } of list) {
    const [known, twin, isTicked] = [there.get(row), rows.get(plainTitle(title)), dated?.chosen?.has(row) === true];
    if (known && goesOn(known.milestone) && (known.isSame || !isTicked)) {
      open.set(plainTitle(title), known.milestone);
      continue;
    }
    if (!isTicked) continue;
    const wrong = (field: Mistake['field'], why: string) => void mistakes.push({ on: 'milestones', row, field, why });
    if (twin !== undefined && title !== '') wrong('title', t(`The same milestone is in row ${twin}.`, `Такая же точка стоит в строке ${twin}.`));
    else if (title !== '' && typed === '') wrong('due', t('There is no day.', 'Не указан день.'));
    else if (title !== '' && month) wrong('due', t('There is a month only. Name the day.', 'Указан только месяц, а нужен день.'));
    else if (title !== '' && due === null) wrong('due', t(`"${typed}" is not a date. Write it like this: 2027-01-15.`, `"${typed}" - не дата. Напишите её так: 15.01.2027.`));
    else {
      const sent: ImportedMilestone = { title, due: due ?? '', ...(pinned ? { pinned } : {}) };
      try {
        const { id } = changeTimeline(copy, { ...sent, do: 'add' }, now, HUMAN_GATE) as Milestone;
        open.set(plainTitle(title), { id, place: dates.length });
        dates.push(sent);
      } catch (e) {
        if (!(e instanceof Refusal)) throw e;
        wrong(e.code.startsWith('title') ? 'title' : e.code.includes('date') ? 'due' : undefined, e.message);
      }
    }
    if (title !== '') rows.set(plainTitle(title), twin ?? row);
  }
  for (const { title, also } of list) {
    const into = open.get(plainTitle(title));
    for (const name of also) if (into !== undefined) open.set(plainTitle(name), into);
  }
  const listed = new Set(list.flatMap(({ title, also }) => [title, ...also].map(plainTitle)));
  // Any other name is one of the board. A file with tasks alone can say its number, or its name without it; a file with milestones has numbers of its own.
  const going = calledOn(board).filter(([m]) => goesOn(m));
  const [whole, parts] = [new Map(going.map(([m, name]) => [plainTitle(name), m])), byOnly(list.length > 0 ? [] : going, ([, name]) => partsIn(name))];
  const intoOf = (name: string): { readonly id: string; readonly place?: number } | undefined => {
    const at = plainTitle(name);
    return listed.has(at) ? open.get(at) : (whole.get(at) ?? (parts.get(at) ?? parts.get(nameIn(name)))?.[0]);
  };

  const here = already(board, cards);
  // What a number of the file is called on the board.
  const names = new Map(cards.flatMap((c) => (here.has(c.row) && !chosen.has(c.row) && c.number ? [[numberIn(c.number), here.get(c.row) as string]] : [])));
  const steps = new Map<number, Step>();
  const send: PlannedCard[] = [];
  /** The numbers of the cards that go, in their order: the board gives them out itself, so a card points at the place of another. */
  const ids: string[] = [];
  for (const card of cards) {
    if (!chosen.has(card.row)) continue;
    const fixes = card.fixes === '' ? undefined : names.get(numberIn(card.fixes));
    const lost = card.fixes !== '' && fixes === undefined ? t(`Fixes No. ${card.fixes} of the file.`, `Исправляет № ${card.fixes} из файла.`) : '';
    const { name, record: told = '' } = card.milestone ?? {};
    const into = name === undefined ? undefined : intoOf(name);
    const without = name !== undefined && into === undefined;
    // Nothing was made on a day that is still to come: it is a day of the plan.
    const { date = '', ...rest } = card.fields;
    const isAhead = date > now.slice(0, 10);
    const record = [without ? told : rest.record, isAhead ? t(`The date in the file: ${date}.`, `Дата в файле: ${date}.`) : '', lost].filter(Boolean).join('\n\n');
    // A repair comes into the milestone of what it fixes, unless the file says otherwise.
    const isApart = into === undefined && fixes !== undefined && card.milestone !== undefined;
    const fields: CardInput = { ...rest, ...(date && !isAhead ? { date } : {}), ...(fixes ? { fixes } : {}), ...(into ? { milestone: into.id } : isApart ? { milestone: null } : {}), ...(record ? { record } : {}) };
    const wrong = (field: Mistake['field'], why: string): string => (mistakes.push({ on: 'cards', row: card.row, field, why }), why);
    let aside: string | null = null;
    if (without) {
      if (listed.has(plainTitle(name))) aside = t(`Without the milestone "${name}": it is not added.`, `Без точки "${name}": она не добавляется.`);
      else if (!dated?.chosen) aside = t(`The board has no open milestone "${name}": the name goes to the description.`, `Открытой точки "${name}" на доске нет: название останется в описании.`);
      else aside = wrong('milestone', t(`"${name}" is neither on the sheet "${dated.file.sheet}" nor among the open milestones of the board.`, `"${name}" нет ни на листе "${dated.file.sheet}", ни среди открытых точек доски.`));
    }
    if (send.length >= LIMITS.imported) {
      steps.set(card.row, { id: null, stage: 'inbox', why: t(`No more than ${LIMITS.imported} at once: import the rest after these.`, `За один раз не больше ${LIMITS.imported}: остальные - следующим заходом.`) });
      continue;
    }
    try {
      const made = importCards(copy, [fields], now, HUMAN_GATE)[0] as Card;
      let [stage, why]: [StageId, string | null] = ['inbox', null];
      if (isAcceptedIn(card)) why = t('Accepted in the file. On the board a person accepts it, so it comes to Inbox.', 'В файле принята. На доске работу принимает человек, поэтому она встанет в Inbox.');
      else if (card.stage !== 'inbox') {
        try {
          stage = moveCard(copy, made.id, card.stage, null, now, HUMAN_GATE).stage;
        } catch (e) {
          if (!(e instanceof Refusal)) throw e;
          why = t(`Comes to Inbox. ${e.message}`, `Встанет в Inbox. ${e.message}`);
        }
      }
      const comesInto = milestoneOf(copy, made.milestone);
      steps.set(card.row, { id: made.id, stage, why: [why, aside].filter(Boolean).join(' ') || null, ...(comesInto ? { milestone: comesInto.title } : {}) });
      const { fixes: target, ...sent } = fields;
      const place = target ? ids.indexOf(target) : -1;
      send.push({ ...sent, ...(target ? { fixes: place < 0 ? target : place } : {}), ...(into ? { milestone: into.place ?? into.id } : {}), ...(stage === 'inbox' ? {} : { stage }) });
      ids.push(made.id);
      if (card.number) names.set(numberIn(card.number), made.id);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      // The title stands beside it.
      steps.set(card.row, { id: null, stage: 'inbox', why: wrong(wrongIn(copy, fields, now), e.message.replace(/^"[^\n]*?": /, '')) });
    }
  }
  return { steps, send, dates, mistakes };
}
