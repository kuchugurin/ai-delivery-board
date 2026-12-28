// The sheet for the customer: one page about the dates, seen before it is sent. Whoever sends it chooses what is on it, and the browser saves it as a PDF.
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CtbButton, CtbCheckbox, CtbDialog, CtbIcon, CtbTextField } from '../../design-system';
import type { Board } from '../../domain/board';
import { lang, t } from '../../i18n';
import { OnPaper } from '../OnPaper';
import { choicesOf, sheetOf } from './sheet';
import type { ClientSheet as Content } from './sheet';
import { toggled } from '../view';
import styles from './ClientSheet.module.css';

/** The name of a project for a customer is not the name of its folder. What was written is kept in this browser. */
interface Words {
  readonly title: string;
  readonly from: string;
}
const keyOf = (tenant: string): string => `kanban-sheet:${tenant}`;
function readWords(tenant: string): Words {
  try {
    const { title, from } = JSON.parse(localStorage.getItem(keyOf(tenant)) ?? '{}') as Partial<Words>;
    return { title: typeof title === 'string' && title.trim() !== '' ? title : tenant, from: typeof from === 'string' ? from : '' };
  } catch {
    return { title: tenant, from: '' };
  }
}
function writeWords(tenant: string, words: Words): void {
  try {
    localStorage.setItem(keyOf(tenant), JSON.stringify(words));
  } catch {
    /* a convenience, not data */
  }
}

export function ClientSheet({ board, tenant, today, onClose }: { readonly board: Board; readonly tenant: string; readonly today: string; readonly onClose: () => void }) {
  const [words, setWords] = useState(() => readWords(tenant));
  const choices = useMemo(() => choicesOf(board, today), [board, today]);
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set(choices.filter((x) => x.isOn).map((x) => x.id)));
  const content = useMemo(() => sheetOf(board, today, shown), [board, today, shown]);
  const [printing, setPrinting] = useState(false);
  const onPrinted = useCallback(() => setPrinting(false), []);
  const page = useRef<HTMLElement>(null);
  const [isOver, setOver] = useState(false);
  // Everything on the page is measured in its own width, so it fits or not whatever the size of the window is.
  useLayoutEffect(() => {
    const el = page.current;
    if (el) setOver(el.scrollHeight > el.clientHeight + 1);
  }, [content, words]);
  const write = (next: Partial<Words>) => {
    const all = { ...words, ...next };
    setWords(all);
    writeWords(tenant, all);
  };
  const title = words.title.trim() === '' ? tenant : words.title.trim();
  const sheet = { title, from: words.from.trim(), content };
  const isEmpty = content.lines.length === 0;
  return (
    <CtbDialog
      isOpen
      size="wide"
      title={t('The sheet for the customer', 'Лист заказчику')}
      onOpenChange={(open) => (open ? undefined : onClose())}
      footer={
        <>
          <CtbButton variant="secondary" onPress={onClose}>
            {t('Close', 'Закрыть')}
          </CtbButton>
          <CtbButton variant="primary" isDisabled={isOver || isEmpty} data-timeline-sheet-save="" onPress={() => setPrinting(true)}>
            <CtbIcon name="printer" size="sm" />
            {t('Save as PDF', 'Сохранить PDF')}
          </CtbButton>
        </>
      }
    >
      <div className={styles.desk} data-timeline-sheet="">
        <div className={styles.side}>
          <CtbTextField label={t('Name of the project', 'Название проекта')} value={words.title} onChange={(next) => write({ title: next })} />
          <CtbTextField label={t('From whom, at the bottom', 'От кого, внизу листа')} value={words.from} onChange={(next) => write({ from: next })} />
          <fieldset className={styles.choices}>
            <legend>{t('What the customer sees', 'Что видит заказчик')}</legend>
            {choices.map((x) => (
              <div key={x.id}>
                <CtbCheckbox isSelected={shown.has(x.id)} onChange={(on) => setShown((was) => toggled(was, x.id, on))}>
                  {x.title}
                </CtbCheckbox>
                {x.late === '' || !shown.has(x.id) ? null : (
                  <span className={styles.late} title={t('The sheet does not say it', 'На листе этого нет')}>
                    {x.late}
                  </span>
                )}
              </div>
            ))}
          </fieldset>
          {isOver ? (
            <p role="alert" className={styles.over}>
              {t('It does not fit on one page. Take off what the customer does not need.', 'Не помещается на одну страницу. Снимите галочки с того, что заказчику не нужно.')}
            </p>
          ) : null}
          <p>{t('There are no cards, costs, names of agents or your own words about the causes on the sheet.', 'Карточек, расходов, имён агентов и ваших слов к причинам на листе нет.')}</p>
          <p>{t('The window of printing will open: choose "Save as PDF" there.', 'Откроется окно печати: выберите в нём "Сохранить как PDF".')}</p>
        </div>
        <div className={styles.view}>
          <Page {...sheet} pageRef={page} />
        </div>
      </div>
      {printing ? (
        <OnPaper name={`${title}, ${content.on}`} onDone={onPrinted}>
          <div className={styles.print}>
            <Page {...sheet} />
          </div>
        </OnPaper>
      ) : null}
    </CtbDialog>
  );
}

/** From so many lines on they stand closer. */
const [CLOSE, CLOSER] = [9, 15];
function Page({ title, from, content, pageRef }: { readonly title: string; readonly from: string; readonly content: Content; readonly pageRef?: React.Ref<HTMLElement> }) {
  const { on, stopped, next, lines } = content;
  return (
    <article ref={pageRef} className={styles.page} lang={lang()} data-close={lines.length >= CLOSER ? 'more' : lines.length >= CLOSE ? '' : undefined}>
      <h1>{title}</h1>
      <p className={styles.on}>{t(`Dates as of ${on}`, `Сроки на ${on}`)}</p>
      {stopped === '' ? null : <p className={styles.stopped}>{stopped}</p>}
      {next === null ? null : (
        <div className={styles.next}>
          <span>{t('The next date', 'Следующая дата')}</span>
          <strong>{next.title}</strong>
          <strong>{next.day}</strong>
        </div>
      )}
      <ol className={styles.lines}>
        {lines.map((x) => (
          <li key={x.id} data-kind={x.kind}>
            <span>{x.title}</span>
            <span>{x.day}</span>
            {x.note === '' ? null : <small>{x.note}</small>}
          </li>
        ))}
      </ol>
      <footer>{[from, on].filter((x) => x !== '').join(', ')}</footer>
    </article>
  );
}
