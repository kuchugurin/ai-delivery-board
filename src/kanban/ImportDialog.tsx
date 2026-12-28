// Cards from a table of Excel: a file is chosen, every task of it is shown with what will become of it, and the ticked ones go to the board. The file
// is read here, in the browser, and goes nowhere: the board gets the cards and not the file.
import { useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { CtbButton, CtbCheckbox, CtbDialog, CtbIcon } from '../design-system';
import { blankTables, cardsOf } from '../cards-file/cards';
import type { FileCard } from '../cards-file/cards';
import { already, isAcceptedIn, planOf } from '../cards-file/plan';
import { readBook } from '../cards-file/read';
import { stageTitle } from '../domain/board';
import type { Board } from '../domain/board';
import { xlsxOfTables } from '../export/xlsx';
import { count, t } from '../i18n';
import { saveAs } from './formats';
import { useKanban } from './KanbanProvider';
import styles from './ImportDialog.module.css';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const saveBook = async (name: string, tables: Parameters<typeof xlsxOfTables>[0]): Promise<void> => saveAs(`${name}.xlsx`, XLSX, await xlsxOfTables(tables));
const takeBlank = () => saveBook(t('onmyok-cards-empty', 'onmyok-карточки-пусто'), blankTables());

/** One request holds a megabyte. */
const ROOM = 900_000;
const cardsWord = (n: number): string => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
const bringWord = (n: number): string => count(n, ['card', 'cards'], ['карточку', 'карточки', 'карточек']);

interface Read {
  readonly file: string;
  /** In the order of the file: a card can fix one that stands before it. */
  readonly cards: readonly FileCard[];
  /** What is offered comes first, and after it what is here or accepted already. */
  readonly shown: readonly FileCard[];
}

export function ImportDialog() {
  const { board, openShelfView, importCards, saving, showNotice } = useKanban();
  const [read, setRead] = useState<Read | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const plan = useMemo(() => (board && read ? planOf(board, read.cards, chosen, new Date().toISOString()) : null), [board, read, chosen]);
  if (board === null) return null;

  const open = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setTrouble(null);
    try {
      const name = file.name.replace(/\.[^.]+$/, '');
      const { cards } = cardsOf(await readBook(new Uint8Array(await file.arrayBuffer())), name);
      const here = already(board, cards);
      const offered = (c: FileCard) => !here.has(c.row) && !isAcceptedIn(c);
      setRead({ file: file.name, cards, shown: [...cards.filter(offered), ...cards.filter((c) => !offered(c))] });
      setChosen(new Set(cards.filter(offered).map((c) => c.row)));
    } catch (e) {
      setRead(null);
      setTrouble(e instanceof RangeError ? t('The file is damaged.', 'Файл повреждён.') : (e as Error).message);
    }
    setBusy(false);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void open(e.dataTransfer.files[0]);
  };
  const close = () => openShelfView(null);
  const n = plan?.send.length ?? 0;
  const bring = async () => {
    if (!plan) return;
    if (new TextEncoder().encode(JSON.stringify(plan.send)).length > ROOM) return setTrouble(t('Too much text for one go. Untick some of the cards and import them after these.', 'Слишком много текста за один раз. Снимите часть галочек и загрузите их следующим заходом.'));
    const r = await importCards(plan.send);
    if (!r.ok) return setTrouble(r.message);
    showNotice(t(`Imported from the file: ${cardsWord(n)}.`, `Загружено из файла: ${cardsWord(n)}.`));
    close();
  };

  return (
    <CtbDialog
      isOpen
      size="wide"
      title={t('Cards from Excel', 'Карточки из Excel')}
      description={
        read
          ? t(`${read.file}: ${cardsWord(read.cards.length)}. Every ticked one becomes a new card; what is on the board is not touched.`, `${read.file}: ${cardsWord(read.cards.length)}. Каждая отмеченная станет новой карточкой, то, что уже на доске, не меняется.`)
          : t('The Excel workbook of the board, a table exported from another board, or your own table.', 'Книга доски в Excel, таблица, выгруженная с другой доски, или своя таблица.')
      }
      onOpenChange={(is) => !is && !saving && close()}
      footer={
        read ? (
          <>
            <CtbButton variant="primary" isDisabled={n === 0 || saving} isLoading={saving} onPress={() => void bring()} data-kanban-import="">
              {n === 0 ? t('Nothing is ticked', 'Ничего не отмечено') : t(`Import ${bringWord(n)}`, `Загрузить ${bringWord(n)}`)}
            </CtbButton>
            <CtbButton variant="quiet" isDisabled={saving} onPress={() => (setRead(null), setTrouble(null))}>
              {t('Another file', 'Другой файл')}
            </CtbButton>
          </>
        ) : undefined
      }
    >
      {read && plan ? (
        <Preview board={board} cards={read.shown} chosen={chosen} steps={plan.steps} onChoose={setChosen} />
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

interface PreviewProps {
  readonly board: Board;
  readonly cards: readonly FileCard[];
  readonly chosen: ReadonlySet<number>;
  readonly steps: ReturnType<typeof planOf>['steps'];
  readonly onChoose: (rows: ReadonlySet<number>) => void;
}
function Preview({ board, cards, chosen, steps, onChoose }: PreviewProps) {
  const here = useMemo(() => already(board, cards), [board, cards]);
  const all = cards.every((c) => chosen.has(c.row));
  const toggle = (row: number, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(row);
    else next.delete(row);
    onChoose(next);
  };
  return (
    <div className={styles.list} role="table" aria-label={t('Tasks of the file', 'Задачи из файла')}>
      <div className={styles.head} role="row">
        <CtbCheckbox labelHidden isSelected={all} isIndeterminate={!all && chosen.size > 0} onChange={(on) => onChoose(new Set(on ? cards.map((c) => c.row) : []))}>
          {t('All', 'Все')}
        </CtbCheckbox>
        <span role="columnheader">{t('Task', 'Задача')}</span>
        <span role="columnheader">{t('Section', 'Раздел')}</span>
        <span role="columnheader">{t('Will stand in', 'Встанет в')}</span>
        <span role="columnheader">{t('Note', 'Примечание')}</span>
      </div>
      {cards.map((c) => {
        const step = steps.get(c.row);
        const known = here.get(c.row);
        const note = [known ? t(`Already here: ${known}.`, `Уже есть: ${known}.`) : '', step?.why ?? (isAcceptedIn(c) && !step ? t('Accepted in the file.', 'В файле принята.') : '')].filter(Boolean).join(' ');
        return (
          <div key={c.row} className={styles.row} role="row" data-off={!step || undefined} data-refused={(step && step.id === null) || undefined}>
            <CtbCheckbox labelHidden isSelected={chosen.has(c.row)} onChange={(on) => toggle(c.row, on)}>
              {c.fields.title}
            </CtbCheckbox>
            <span role="cell" className={styles.title} title={c.fields.title}>{c.fields.title}</span>
            <span role="cell" className={styles.quiet} title={c.fields.section}>{c.fields.section ?? ''}</span>
            <span role="cell" className={styles.quiet}>{step?.id ? stageTitle(step.stage) : ''}</span>
            <span role="cell" className={styles.note} title={note}>{note}</span>
          </div>
        );
      })}
    </div>
  );
}
