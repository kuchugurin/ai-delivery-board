// Cards from a table of Excel, and the milestones they come into: a file is chosen, every row of it is shown with what will become of it, and the ticked
// ones go to the board. The file is read here, in the browser, and goes nowhere: the board gets the cards and not the file.
import { useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { CtbButton, CtbCheckbox, CtbDialog, CtbIcon, CtbSelect } from '../design-system';
import { blankTables, cardsOf } from '../cards-file/cards';
import type { ChosenSheets, FileCard, FileCards } from '../cards-file/cards';
import type { FileMilestone, FileMilestones } from '../cards-file/milestones';
import { already, alreadyDated, isAcceptedIn, mistakeWords, planOf } from '../cards-file/plan';
import type { KnownMilestone, Plan } from '../cards-file/plan';
import { plainTitle, readBook } from '../cards-file/read';
import type { BookSheet } from '../cards-file/read';
import { goesOn, stageTitle } from '../domain/board';
import type { Board } from '../domain/board';
import { xlsxOfTables } from '../export/xlsx';
import { count, t } from '../i18n';
import { saveAs } from './formats';
import { useKanban } from './KanbanProvider';
import { dayLong } from './timeline/words';
import { momentOn } from './today';
import styles from './ImportDialog.module.css';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const saveBook = async (name: string, tables: Parameters<typeof xlsxOfTables>[0]): Promise<void> => saveAs(`${name}.xlsx`, XLSX, await xlsxOfTables(tables));
const takeBlank = () => saveBook(t('onmyok-cards-empty', 'onmyok-карточки-пусто'), blankTables());

/** One request holds a megabyte. */
const ROOM = 900_000;
/** So many mistakes are read at once: whoever has more of them has one cause for all. */
const MISTAKES = 5;
const cardsWord = (n: number): string => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
const bringWord = (n: number): string => count(n, ['card', 'cards'], ['карточку', 'карточки', 'карточек']);
const datesWord = (n: number): string => count(n, ['milestone', 'milestones'], ['точка', 'точки', 'точек']);
const bringDates = (n: number): string => count(n, ['milestone', 'milestones'], ['точку', 'точки', 'точек']);
/** "12 cards and 3 milestones", and what there is none of is not named. */
const both = (n: number, m: number, cards: (n: number) => string, dates: (n: number) => string): string =>
  [...(n > 0 || m === 0 ? [cards(n)] : []), ...(m > 0 ? [dates(m)] : [])].join(t(' and ', ' и '));
export const inAll = (n: number, m: number): string => both(n, m, cardsWord, datesWord);

interface Read {
  readonly file: string;
  /** Read again when a person says that the tasks or the milestones are on another sheet: `on`. */
  readonly sheets: readonly BookSheet[];
  readonly on: ChosenSheets;
  /** In the order of the file: a card can fix one that stands before it. */
  readonly of: FileCards;
  /** What is offered comes first, and after it what is here or accepted already. */
  readonly shown: readonly FileCard[];
}
/** The ticked rows, by their numbers on the two sheets. */
interface Chosen {
  readonly cards: ReadonlySet<number>;
  readonly dates: ReadonlySet<number>;
}
const NOTHING: Chosen = { cards: new Set(), dates: new Set() };
/** The ticks of a sheet that somebody has looked at, and what of it was on the board then. */
type Kept = ReadonlyMap<string, { readonly chosen: ReadonlySet<number>; readonly seen: ReadonlySet<number> }>;
/** It goes on under this very name, so it cannot be added once more. One whose number alone is another can be. */
const isFixed = (known: KnownMilestone | undefined): boolean => known !== undefined && known.isSame && goesOn(known.milestone);
/** Of the rows of a file those that are on the board already. */
const onBoard = (board: Board, { cards, milestones }: FileCards): Chosen => ({
  cards: new Set(already(board, cards).keys()),
  dates: new Set([...alreadyDated(board, milestones?.list ?? [])].flatMap(([row, known]) => (isFixed(known) ? [row] : []))),
});
const rowsOf = (list: readonly { readonly row: number }[]): ReadonlySet<number> => new Set(list.map((x) => x.row));
const without = (rows: ReadonlySet<number>, gone: ReadonlySet<number>): ReadonlySet<number> => new Set([...rows].filter((r) => !gone.has(r)));

export function ImportDialog() {
  const { board, can, today, openShelfView, openTimeline, importPlan, saving, showNotice } = useKanban();
  const [read, setRead] = useState<Read | null>(null);
  const [chosen, setChosen] = useState(NOTHING);
  const [seen, setSeen] = useState(NOTHING);
  const [kept, setKept] = useState<Kept>(new Map());
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const plan = useMemo(() => {
    if (!board || !read) return null;
    const { cards, milestones } = read.of;
    return planOf(board, cards, chosen.cards, momentOn(today), milestones && { file: milestones, chosen: can.lead ? chosen.dates : null });
  }, [board, read, chosen, today, can.lead]);
  /** `seen`: at the last look. */
  const here = useMemo(() => (board && read ? onBoard(board, read.of) : NOTHING), [board, read]);
  // Somebody else may bring the same while the window is open, and an answer of the board may get lost on its way: what has come loses its tick.
  if (here !== seen) {
    setSeen(here);
    setChosen({ cards: without(chosen.cards, without(here.cards, seen.cards)), dates: without(chosen.dates, here.dates) });
  }
  if (board === null) return null;

  const choose = (next: Partial<Chosen>) => {
    setTrouble(null);
    setChosen((was) => ({ ...was, ...next }));
  };
  /** `was`: read before from other sheets of the same file. Whoever comes back to a sheet finds the ticks as they left them. */
  const take = (file: string, sheets: readonly BookSheet[], on: ChosenSheets, was: Read | null = null) => {
    const of = cardsOf(sheets, file.replace(/\.[^.]+$/, ''), on);
    const now = onBoard(board, of);
    const offered = (c: FileCard) => !now.cards.has(c.row) && !isAcceptedIn(c);
    const dates = can.lead ? (of.milestones?.list ?? []) : [];
    const dated = alreadyDated(board, dates);
    const keys = ({ sheet, milestones }: FileCards) => ({ cards: `cards ${sheet}`, dates: `dates ${milestones?.sheet}` });
    const all: Kept = was ? new Map([...kept, ...(['cards', 'dates'] as const).map((kind) => [keys(was.of)[kind], { chosen: chosen[kind], seen: seen[kind] }] as const)]) : new Map();
    const ticks = (kind: keyof Chosen, fresh: () => ReadonlySet<number>): ReadonlySet<number> => {
      const old = all.get(keys(of)[kind]);
      return old ? without(old.chosen, without(now[kind], old.seen)) : fresh();
    };
    setRead({ file, sheets, on, of, shown: [...of.cards.filter(offered), ...of.cards.filter((c) => !offered(c))] });
    setKept(all);
    setSeen(now);
    setChosen({ cards: ticks('cards', () => rowsOf(of.cards.filter(offered))), dates: ticks('dates', () => rowsOf(dates.filter((m) => m.over === null && !dated.has(m.row)))) });
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setTrouble(null);
    try {
      take(file.name, await readBook(new Uint8Array(await file.arrayBuffer())), {});
    } catch (e) {
      setRead(null);
      setTrouble(e instanceof RangeError ? t('The file is damaged.', 'Файл повреждён.') : (e as Error).message);
    }
    setBusy(false);
  };
  /** One sheet is read as one thing: what is chosen last holds. `null`: none of them. The list that nobody has touched follows the other: the milestones are those the tasks name. */
  const readOn = (kind: keyof ChosenSheets, name: string | null) => {
    if (!read) return;
    setTrouble(null);
    const other = kind === 'tasks' ? 'dates' : 'tasks';
    const isFree = read.on[other] !== undefined && (name === null || read.on[other] !== name);
    try {
      take(read.file, read.sheets, { [kind]: name, ...(isFree ? { [other]: read.on[other] } : {}) }, read);
    } catch (e) {
      setTrouble((e as Error).message);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void open(e.dataTransfer.files[0]);
  };
  const close = () => openShelfView(null);
  const wrong = plan?.mistakes ?? [];
  // What is ticked, also when the board cannot take it as it is.
  const n = (plan?.send.length ?? 0) + wrong.filter((x) => x.on === 'cards' && plan?.steps.get(x.row)?.id === null).length;
  const m = (plan?.dates.length ?? 0) + wrong.filter((x) => x.on === 'milestones').length;
  const untick = () => {
    const rows = (on: 'cards' | 'milestones') => rowsOf(wrong.filter((x) => x.on === on));
    choose({ cards: without(chosen.cards, rows('cards')), dates: without(chosen.dates, rows('milestones')) });
    // The button goes away with the mistakes: the keyboard goes on to what can be pressed now.
    window.setTimeout(() => {
      // On a phone the tables have no heads, so not every tick is on the page.
      const ready = [...(list.current?.closest('[role=dialog]')?.querySelectorAll<HTMLElement>('[data-kanban-import], [role=table] input') ?? [])].filter((x) => !x.matches(':disabled') && x.getClientRects().length > 0);
      (ready.find((x) => x.matches('button')) ?? ready[0])?.focus();
    });
  };
  const bring = async () => {
    if (!plan) return;
    if (new TextEncoder().encode(JSON.stringify([plan.send, plan.dates])).length > ROOM) return setTrouble(t('Too much text for one go. Untick some of the cards and import them after these.', 'Слишком много текста за один раз. Снимите часть галочек и загрузите их следующим заходом.'));
    const r = await importPlan(plan.send, plan.dates);
    if (!r.ok) return setTrouble(r.message);
    showNotice(t(`Imported from the file: ${inAll(n, m)}.`, `Загружено из файла: ${inAll(n, m)}.`));
    close();
    // The dates have a tab of their own, and before the first one it is not there.
    if (m > 0) openTimeline();
  };
  const isDated = read !== null && (read.of.cards.some((c) => c.milestone) || [...(plan?.steps.values() ?? [])].some((s) => s.milestone));
  const dates = read?.of.milestones?.list ?? [];
  const file = read && `${read.file}: ${inAll(read.of.cards.length, can.lead ? dates.length : 0)}.`;
  const [taskSheets, dateSheets] = [read?.of.choice.tasks ?? [], can.lead ? (read?.of.choice.dates ?? []) : []];

  return (
    <CtbDialog
      isOpen
      size="wide"
      title={t('Import from Excel', 'Загрузить из Excel')}
      description={
        read
          ? t(`${file} The ticked rows are added to the board. What is on it already does not change.`, `${file} Отмеченные строки добавятся на доску. То, что на ней уже есть, не изменится.`)
          : t(
              'The Excel workbook of the board, a table exported from another board, or your own one. Dates have a sheet of their own: the empty table has it.',
              'Книга доски в Excel, таблица, выгруженная с другой доски, или своя. Сроки стоят на отдельном листе: он есть в пустой таблице.',
            )
      }
      onOpenChange={(is) => !is && !saving && close()}
      footer={
        read ? (
          <div className={styles.actions}>
            <CtbButton variant="primary" isDisabled={n + m === 0 || wrong.length > 0} isPending={saving} onPress={() => void bring()} data-kanban-import="">
              {n + m === 0 ? t('Nothing is ticked', 'Ничего не отмечено') : t(`Import ${both(n, m, bringWord, bringDates)}`, `Загрузить ${both(n, m, bringWord, bringDates)}`)}
            </CtbButton>
            <CtbButton variant="quiet" isDisabled={saving} onPress={() => (setRead(null), setTrouble(null))}>
              {t('Another file', 'Другой файл')}
            </CtbButton>
          </div>
        ) : undefined
      }
    >
      {read && plan ? (
        <>
          {taskSheets.length + dateSheets.length === 0 ? null : (
            <div className={styles.sheets} data-kanban-sheets="">
              <SheetPick label={t('Tasks from the sheet', 'Задачи с листа')} none={t('No tasks', 'Без задач')} names={taskSheets} now={read.of.sheet} isDisabled={saving} onChoose={(name) => readOn('tasks', name)} />
              <SheetPick label={t('Milestones from the sheet', 'Точки с листа')} none={t('No milestones', 'Без точек')} names={dateSheets} now={read.of.milestones?.sheet} isDisabled={saving} onChoose={(name) => readOn('dates', name)} />
            </div>
          )}
          {read.of.unread.length === 0 ? null : (
            <p className={styles.unread} data-kanban-unread="">
              {read.of.unread.join(' ')}
            </p>
          )}
          {wrong.length === 0 ? null : (
            <section className={styles.mistakes} role="status" data-kanban-mistakes={wrong.length}>
              <p>{t('The board cannot take this. Put it right in the file, or untick these rows.', 'Так доска не возьмёт. Исправьте в файле или снимите галочки с этих строк.')}</p>
              <ul>
                {wrong.slice(0, MISTAKES).map((x) => (
                  <li key={`${x.on}:${x.row}:${x.field}`}>{mistakeWords(read.of, x)}</li>
                ))}
                {wrong.length > MISTAKES ? <li>{t(`${wrong.length - MISTAKES} more`, `Ещё ${wrong.length - MISTAKES}`)}</li> : null}
              </ul>
              <CtbButton variant="secondary" size="sm" onPress={untick} data-kanban-untick="">
                {t('Untick these rows', 'Снять галочки с этих строк')}
              </CtbButton>
            </section>
          )}
          <div ref={list} className={styles.list} data-dated={isDated || undefined}>
            {dates.length === 0 || !read.of.milestones ? null : can.lead ? (
              <Dates board={board} file={read.of.milestones} chosen={chosen.dates} mistakes={wrong} today={today} onChoose={(dates) => choose({ dates })} />
            ) : (
              <p className={styles.quiet}>{t('Milestones are set by whoever accepts the work, so those of the file are not imported.', 'Контрольные точки ставит тот, кто принимает работу, поэтому точки из файла не загрузятся.')}</p>
            )}
            {read.shown.length > 0 ? <Preview board={board} cards={read.shown} chosen={chosen.cards} plan={plan} isDated={isDated} onChoose={(cards) => choose({ cards })} /> : null}
          </div>
        </>
      ) : (
        <div className={styles.place} data-over={over || undefined} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
          <CtbIcon name="upload" size="lg" />
          <p>{t('Drop an .xlsx file here', 'Перетащите сюда файл .xlsx')}</p>
          <div className={styles.ways}>
            <CtbButton variant="primary" isLoading={busy} onPress={() => input.current?.click()}>
              {t('Choose a file', 'Выбрать файл')}
            </CtbButton>
            <CtbButton variant="secondary" onPress={() => void takeBlank()} data-kanban-blank="">
              <CtbIcon name="download" size="sm" />
              {t('Empty table', 'Пустая таблица')}
            </CtbButton>
          </div>
          <input ref={input} type="file" accept=".xlsx" hidden data-kanban-file="" onChange={(e) => (void open(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
      )}
      {trouble ? (
        <p className={styles.trouble} role="alert">
          {trouble}
        </p>
      ) : null}
    </CtbDialog>
  );
}

interface SheetPickProps {
  readonly label: string;
  /** What it is called when no sheet is read. */
  readonly none: string;
  readonly names: readonly string[];
  readonly now: string | undefined;
  readonly isDisabled: boolean;
  readonly onChoose: (name: string | null) => void;
}
/** Which sheet is read, where it is not certain. */
function SheetPick({ label, none, names, now, isDisabled, onChoose }: SheetPickProps) {
  if (names.length === 0) return null;
  // No sheet of Excel can have a colon in its name.
  const is = now !== undefined && names.includes(now) ? now : ':';
  return <CtbSelect label={label} items={[...names.map((name) => ({ id: name, label: name })), { id: ':', label: none }]} selectedKey={is} isDisabled={isDisabled} onSelectionChange={(name) => onChoose(name === ':' ? null : name)} />;
}

const toggled = (rows: ReadonlySet<number>, row: number, on: boolean): ReadonlySet<number> => (on ? new Set([...rows, row]) : without(rows, new Set([row])));
/** The tick over a table: for every row that may be ticked. */
function All({ rows, chosen, onChoose }: { readonly rows: ReadonlySet<number>; readonly chosen: ReadonlySet<number>; readonly onChoose: (rows: ReadonlySet<number>) => void }) {
  const all = rows.size > 0 && [...rows].every((r) => chosen.has(r));
  return (
    <CtbCheckbox labelHidden isDisabled={rows.size === 0} isSelected={all} isIndeterminate={!all && chosen.size > 0} onChange={(on) => onChoose(on ? rows : new Set())}>
      {t('All', 'Все')}
    </CtbCheckbox>
  );
}

/** What is said of a milestone that is not simply new. `known`: the one of this name on the board. */
function noteOf(m: FileMilestone, known: KnownMilestone | undefined, today: string): string {
  const { reached, due = '', title } = known?.milestone ?? {};
  const here = `${t('Already here', 'Уже есть')}${known?.isSame === false ? `: "${title}"` : ''}`;
  if (known && goesOn(known.milestone)) return due === m.due ? `${here}.` : t(`${here}, by ${dayLong(due, today)}. The file does not move it.`, `${here}, к ${dayLong(due, today)}. Файл её не сдвинет.`);
  const was = known === undefined ? '' : reached ? t(`${here}, and reached.`, `${here}, и пройдена.`) : t(`${here}, and cancelled.`, `${here}, и отменена.`);
  const over = m.over === null ? '' : m.over === 'reached' ? t('Reached in the file. On the board a person says so.', 'В файле пройдена. На доске это отмечает человек.') : t('Cancelled in the file.', 'В файле отменена.');
  return [was, over, m.pinned ? t('The date is pinned.', 'Дата закреплена.') : ''].filter(Boolean).join(' ');
}

interface DatesProps {
  readonly board: Board;
  readonly file: FileMilestones;
  readonly chosen: ReadonlySet<number>;
  readonly mistakes: Plan['mistakes'];
  readonly today: string;
  readonly onChoose: (rows: ReadonlySet<number>) => void;
}
function Dates({ board, file, chosen, mistakes, today, onChoose }: DatesProps) {
  const there = useMemo(() => alreadyDated(board, file.list), [board, file]);
  const isFree = ({ row }: FileMilestone): boolean => !isFixed(there.get(row));
  return (
    <div className={styles.dates} role="table" aria-label={t('Milestones of the file', 'Контрольные точки из файла')}>
      <div className={styles.head} role="row">
        <All rows={rowsOf(file.list.filter(isFree))} chosen={chosen} onChoose={onChoose} />
        <span role="columnheader">{t('What will be ready', 'Что будет готово')}</span>
        <span role="columnheader">{t('By what day', 'К какому дню')}</span>
        <span role="columnheader">{t('Note', 'Примечание')}</span>
      </div>
      {file.list.map((m) => {
        const wrong = mistakes.find((x) => x.on === 'milestones' && x.row === m.row);
        const note = wrong?.why ?? noteOf(m, there.get(m.row), today);
        return (
          <div key={m.row} className={styles.row} role="row" data-off={!chosen.has(m.row) || undefined} data-refused={wrong !== undefined || undefined}>
            <CtbCheckbox labelHidden isDisabled={!isFree(m)} isSelected={chosen.has(m.row)} onChange={(on) => onChoose(toggled(chosen, m.row, on))}>
              {m.title || t(`Row ${m.row}`, `Строка ${m.row}`)}
            </CtbCheckbox>
            <span role="cell" className={styles.title}>{m.title}</span>
            <span role="cell" className={styles.quiet}>{m.due === null ? m.typed : dayLong(m.due, today)}</span>
            <span role="cell" className={styles.note}>{note}</span>
          </div>
        );
      })}
    </div>
  );
}

interface PreviewProps {
  readonly board: Board;
  readonly cards: readonly FileCard[];
  readonly chosen: ReadonlySet<number>;
  readonly plan: Plan;
  /** Some card comes into a milestone. */
  readonly isDated: boolean;
  readonly onChoose: (rows: ReadonlySet<number>) => void;
}
function Preview({ board, cards, chosen, plan, isDated, onChoose }: PreviewProps) {
  const here = useMemo(() => already(board, cards), [board, cards]);
  const titles = useMemo(() => new Map([...board.cards, ...board.archive, ...board.trash].map((c) => [c.id, c.title])), [board]);
  /** Known by its number and not by its title: a person sees which card that is. */
  const nameOf = (id: string, title: string): string => (plainTitle(titles.get(id) ?? '') === plainTitle(title) ? id : `${id}, "${titles.get(id)}"`);
  return (
    <div className={styles.cards} role="table" aria-label={t('Tasks of the file', 'Задачи из файла')}>
      <div className={styles.head} role="row">
        <All rows={rowsOf(cards)} chosen={chosen} onChoose={onChoose} />
        <span role="columnheader">{t('Task', 'Задача')}</span>
        {isDated ? <span role="columnheader">{t('Milestone', 'Точка')}</span> : null}
        <span role="columnheader">{t('Section', 'Раздел')}</span>
        <span role="columnheader">{t('Will stand in', 'Встанет в')}</span>
        <span role="columnheader">{t('Note', 'Примечание')}</span>
      </div>
      {cards.map((c) => {
        const step = plan.steps.get(c.row);
        const known = here.get(c.row);
        const isWrong = plan.mistakes.some((x) => x.on === 'cards' && x.row === c.row);
        // What it comes into; of a card that stays in the file, what the file says.
        const into = (step ? step.milestone : known ? undefined : c.milestone?.name) ?? '';
        const note = [known ? t(`Already here: ${nameOf(known, c.fields.title)}.`, `Уже есть: ${nameOf(known, c.fields.title)}.`) : '', step?.why ?? (isAcceptedIn(c) && !step ? t('Accepted in the file.', 'В файле принята.') : '')].filter(Boolean).join(' ');
        return (
          <div key={c.row} className={styles.row} role="row" data-off={!step || undefined} data-refused={isWrong || (step && step.id === null) || undefined}>
            <CtbCheckbox labelHidden isSelected={chosen.has(c.row)} onChange={(on) => onChoose(toggled(chosen, c.row, on))}>
              {c.fields.title}
            </CtbCheckbox>
            <span role="cell" className={styles.title} title={c.fields.title}>{c.fields.title}</span>
            {isDated ? <span role="cell" className={styles.quiet} title={into}>{into}</span> : null}
            <span role="cell" className={styles.quiet} title={c.fields.section}>{c.fields.section ?? ''}</span>
            <span role="cell" className={styles.quiet}>{step?.id && !isWrong ? stageTitle(step.stage) : ''}</span>
            <span role="cell" className={styles.note} title={note}>{note}</span>
          </div>
        );
      })}
    </div>
  );
}
