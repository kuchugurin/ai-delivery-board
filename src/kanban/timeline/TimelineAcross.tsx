// All the projects on one scale: a row for each, with its nearest date, what waits there and whether it will be ready in time. Nothing is moved here: a press on a row opens the
// timeline of that project. In a narrow window it is a list.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { CtbButton, CtbEmptyState, CtbErrorState, CtbIcon, CtbLoadingState } from '../../design-system';
import type { DateAhead } from '../../domain/dates';
import { lang, t } from '../../i18n';
import { useKanban } from '../KanbanProvider';
import { toggled } from '../view';
import { acrossOf } from './across';
import type { Across, AcrossLine } from './across';
import { rangeOf, sideOf, widthOf, xOf } from './scale';
import type { Axis } from './scale';
import { NARROW, readTitle, useRoom, writeTitle } from './room';
import { Head, Lines, useFrame } from './TimelineFrame';
import { TimelineLegend } from './TimelineLegend';
import { FoldRow, Lane, Word, kindOf } from './TimelineRows';
import type { Does, Seen, Sheet } from './TimelineRows';
import { useAcross } from './useAcross';
import { useDeskKeys } from './useDesk';
import type { Desk } from './useDesk';
import type { TimeScale } from './useTimeScale';
import { bandWords, dayLong, dayShort, forecastWords } from './words';
import styles from './Timeline.module.css';

const [GOING, SILENT] = ['going', 'silent'];
const FOLDS = [
  { row: GOING, of: (x: Across) => x.going, title: () => t('On plan ·', 'Идут по плану ·') },
  { row: SILENT, of: (x: Across) => x.silent, title: () => t('No forecast yet ·', 'Пока без прогноза ·') },
] as const;
type Opens = (line: AcrossLine) => void;

const kind = (d: DateAhead) => kindOf(d.standing, d.forecast ?? undefined);
const wordsOf = (d: DateAhead, today: string): string => [`${d.title}: ${dayLong(d.due, today)}`, forecastWords(d.forecast ?? undefined, d.open, today)].filter((x) => x !== '').join('\n');
const waitsWords = (n: number): string => t(`waits for you: ${n}`, `ждёт вас: ${n}`);

export function TimelineAcross({ desk }: { readonly desk: Desk }) {
  const { openTimelineOf } = useKanban();
  const { data, trouble, load } = useAcross();
  const page = useRef<HTMLDivElement>(null);
  const { wide, bar } = useRoom(page);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  useDeskKeys(desk);
  const { finding, showAcross } = desk;
  const all = useMemo(() => (data === null ? null : acrossOf(data.dates, data.today, finding)), [data, finding]);
  const does = useMemo<Does>(() => ({ fold: (row) => setOpen((was) => toggled(was, row)), open: () => undefined, cardMenu: () => undefined }), []);
  const opens = useMemo<Opens>(
    () =>
      ({ project, near }) =>
        openTimelineOf?.(project, near.id, () => showAcross(false)),
    [openTimelineOf, showAcross],
  );
  const common = { all, today: data?.today ?? '', open, does, opens };
  const body = () => {
    if (all === null) return trouble === null ? <CtbLoadingState label={t('Reading the projects…', 'Читаю проекты…')} /> : <CtbErrorState title={t('The projects did not load', 'Проекты не загрузились')} description={trouble} action={<CtbButton variant="secondary" onPress={load}>{t('Try again', 'Повторить')}</CtbButton>} />;
    if (all.shown.length === 0 && finding.trim() !== '') return <CtbEmptyState icon="search" title={t('No such project', 'Такого проекта нет')} description={t('Clear the search to see all of them.', 'Очистите поиск, чтобы увидеть все.')} />;
    if (all.shown.length + all.going.length + all.silent.length === 0) return <CtbEmptyState title={t('No dates ahead', 'Впереди нет ни одной даты')} description={t('A project comes here with its first milestone.', 'Проект появится здесь с первой контрольной точкой.')} />;
    return wide < NARROW ? <List {...common} all={all} /> : <Table {...common} all={all} scale={desk.scale} />;
  };
  return (
    <div ref={page} className={styles.page} style={{ '--bar': `${bar}px` } as CSSProperties} data-timeline-across="">
      {wide === 0 ? null : body()}
      {/* A list that is not whole says so. */}
      {data !== null && data.unread.length > 0 ? (
        <p className={styles.unread} title={data.unread.map((x) => `${x.name}: ${x.why}`).join('\n')}>
          {t('Not read:', 'Не прочитаны:')} {data.unread.map((x) => x.name).join(', ')}
        </p>
      ) : null}
      {desk.legend ? <TimelineLegend across onClose={() => desk.showLegend(false)} /> : null}
    </div>
  );
}

interface Shown {
  readonly all: Across;
  readonly today: string;
  readonly open: ReadonlySet<string>;
  readonly does: Does;
  readonly opens: Opens;
}

function Table({ all, today, open, does, opens, scale }: Shown & { readonly scale: TimeScale }) {
  const table = useRef<HTMLDivElement>(null);
  const cell = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState(readTitle);
  const wanted = useMemo(() => rangeOf([...all.shown, ...all.going, ...all.silent].flatMap((x) => [x.near, ...x.later].flatMap((d) => [d.due, d.forecast?.likely ?? d.due, d.forecast?.safe ?? d.due])), today), [all, today]);
  const frame = useFrame(scale, { table, cell, wanted, earliest: undefined, today, isHeld: false });
  const { axis, now, pan, wide, wheel, takeScale } = frame;
  const language = lang();
  const sheet = useMemo<Sheet>(() => ({ axis, today, now, pauses: [], lang: language }), [axis, today, now, language]);
  const seen: Seen = { from: pan, wide };
  const turn = useRef(wheel);
  useLayoutEffect(() => void (turn.current = wheel));
  useEffect(() => {
    const el = table.current;
    if (!el) return;
    // Not through React: it listens passively (TimelineTable.tsx).
    const onWheel = (e: WheelEvent) => (turn.current(e) ? e.preventDefault() : undefined);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const rowOf = (x: AcrossLine) => <Row key={x.project} line={x} side={sideFor(x, axis, seen, today)} sheet={sheet} opens={opens} />;
  return (
    <div ref={table} role="table" aria-label={t('Projects and their dates', 'Проекты и их даты')} className={styles.table} data-past={pan > 0 ? '' : undefined} data-across="" style={{ '--now': `${now}px`, '--title': `${title}px` } as CSSProperties} onPointerDown={takeScale}>
      <Head
        cell={cell}
        names={[t('Project', 'Проект'), t('Your turn', 'Ждут вас')]}
        frame={frame}
        title={title}
        onTitle={(next, isDone) => {
          setTitle(next);
          if (isDone) writeTitle(next);
        }}
      >
        {null}
      </Head>
      <div className={styles.body}>
        <Lines frame={frame} />
        <div role="rowgroup">{all.shown.map(rowOf)}</div>
        {FOLDS.map(({ row, of, title: name }) =>
          of(all).length === 0 ? null : (
            <div key={row} role="rowgroup">
              <FoldRow row={row} title={name()} count={of(all).length} open={open.has(row)} sheet={sheet} does={does}>
                {open.has(row) ? null : of(all).map((x) => <span key={x.project} role="img" className={styles.node} data-small="" title={`${x.project}. ${wordsOf(x.near, today)}`} aria-label={`${x.project}. ${wordsOf(x.near, today)}`} style={{ insetInlineStart: xOf(axis, x.near.due) }} />)}
              </FoldRow>
              {open.has(row) ? of(all).map(rowOf) : null}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

type Side = 'left' | 'right' | 'before' | 'after';
/** Where the date stands: not over the later ones, and at the edge of the window when its node is out of it. */
function sideFor({ near, later }: AcrossLine, axis: Axis, { from, wide }: Seen, today: string): Side {
  const [x, end] = [xOf(axis, near.due), from + wide];
  if (x < from) return 'before';
  if (x > end) return 'after';
  const blocks = later.map((d) => xOf(axis, d.due)).map((at) => ({ from: at - 6, to: at + 6, cost: 3 }));
  return sideOf(x, 22 + widthOf(dayShort(near.due, today)), [{ from: -Infinity, to: from, cost: 6 }, { from: end, to: Infinity, cost: 6 }, ...blocks]);
}

const Row = memo(function Row({ line, side, sheet, opens }: { readonly line: AcrossLine; readonly side: Side; readonly sheet: Sheet; readonly opens: Opens }) {
  const { axis, today } = sheet;
  const { project, near, later, waits, verdict } = line;
  const [x, last] = [xOf(axis, near.due), later.at(-1)];
  const isOut = side === 'before' || side === 'after';
  const date = (
    <span className={styles.day} data-kind={kind(near)} data-side={side} style={isOut ? undefined : side === 'left' ? { insetInlineEnd: `calc(100% - ${x}px)` } : { insetInlineStart: x }}>
      {isOut ? <i>{side === 'before' ? '\u2190' : '\u2192'}</i> : null}
      <span>{dayShort(near.due, today)}</span>
    </span>
  );
  return (
    // A press anywhere on the row opens the project. For the keyboard its name is a button.
    <div role="row" className={styles.row} data-goes="" data-project={project} onClick={(e) => ((e.target as Element).closest('button') ? undefined : opens(line))}>
      <div role="rowheader" className={styles.title}>
        <button type="button" className={styles.project} title={`${project}. ${near.title}`} onClick={() => opens(line)}>
          <span className={styles.name}>{project}</span>
          <span className={styles.name}>{near.title}</span>
        </button>
      </div>
      <div role="cell">{waits > 0 ? <span data-yours="">{waits}</span> : null}</div>
      <div role="cell">
        <Word verdict={verdict} />
      </div>
      <div role="cell" className={styles.scale} data-timeline-scale="">
        <div className={styles.film} data-timeline-film="">
          {last && xOf(axis, last.due) > x ? <i className={styles.track} style={{ insetInlineStart: x, inlineSize: xOf(axis, last.due) - x }} /> : null}
          <Lane said={near.forecast ?? undefined} due={x} axis={axis} today={today} open={near.open} words={false} />
          {later.map((d) => (
            <span key={d.id} role="img" className={styles.node} data-small="" data-kind={kind(d)} title={wordsOf(d, today)} aria-label={wordsOf(d, today)} style={{ insetInlineStart: xOf(axis, d.due) }} />
          ))}
          <span role="img" className={styles.node} data-kind={kind(near)} title={wordsOf(near, today)} aria-label={wordsOf(near, today)} style={{ insetInlineStart: x }} />
          {isOut ? null : date}
        </div>
        {isOut ? date : null}
      </div>
      <div role="cell" />
    </div>
  );
});

function List({ all, today, open, does, opens }: Shown) {
  const lineOf = (x: AcrossLine) => (
    <li key={x.project} className={styles.stopLine} data-kind={kind(x.near)} data-goes="" data-project={x.project}>
      <span className={styles.date}>{dayShort(x.near.due, today)}</span>
      <span className={styles.node} data-kind={kind(x.near)} />
      <div className={styles.words}>
        <button type="button" className={styles.what} onClick={() => opens(x)}>
          {x.project}
        </button>
        <div>{x.near.title}</div>
        <div className={styles.values}>
          <Word verdict={x.verdict} />
          {x.waits > 0 ? <span data-yours="">{waitsWords(x.waits)}</span> : null}
        </div>
        {x.near.forecast?.likely ? <span title={forecastWords(x.near.forecast, x.near.open, today)}>{bandWords(x.near.forecast, today)}</span> : null}
      </div>
    </li>
  );
  return (
    <ul className={styles.path}>
      {all.shown.map(lineOf)}
      {FOLDS.map(({ row, of, title }) =>
        of(all).length === 0 ? null : (
          <li key={row} className={styles.plainLine}>
            <button type="button" className={styles.foldLine} aria-expanded={open.has(row)} onClick={() => does.fold(row)}>
              <CtbIcon name={open.has(row) ? 'chevron-down' : 'chevron-right'} size="sm" />
              {title()} {of(all).length}
            </button>
          </li>
        ),
      ).flatMap((fold, i) => [fold, ...(open.has(FOLDS[i]?.row ?? '') ? (FOLDS[i]?.of(all) ?? []).map(lineOf) : [])])}
    </ul>
  );
}
