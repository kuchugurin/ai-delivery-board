// What a table over a scale of days has around its rows: the head with the days, the lines through all the rows, and the window through which the scale is looked at. The table of one
// project stands in it, and that of all of them.
import { useLayoutEffect, useMemo, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode, RefObject } from 'react';
import { CtbFieldInfo } from '../../design-system';
import { daysTo } from '../../domain/timeline';
import { t } from '../../i18n';
import { WEEKENDS_FROM, dayAt, labelsOf, stillHolds, ticksOf, viewsOf, widthOf, xOf } from './scale';
import type { Axis, Range, Tick } from './scale';
import { useHand } from './useHand';
import type { TimeScale } from './useTimeScale';
import { forecastHint } from './words';
import styles from './Timeline.module.css';

/** The window of the scale is kept in days from here: it stays where it is when the scale begins with another day. */
const ZERO = '1970-01-01';

export interface Frame {
  readonly axis: Axis;
  /** The line of today, from the beginning of the scale. */
  readonly now: number;
  /** The part of the scale in the window: from here, and so much of it. */
  readonly pan: number;
  readonly wide: number;
  /** The lines of the days, in pixels of the window. */
  readonly ticks: readonly Tick[];
  /** Go so far from the beginning of the scale; `slide` stops at its ends. */
  readonly showFrom: (x: number) => void;
  readonly slide: (x: number) => void;
  /** The wheel, with Ctrl and sideways. `false`: it was turned for the page. */
  readonly wheel: (e: WheelEvent) => boolean;
  /** The empty scale is taken in the hand. */
  readonly takeScale: (event: PointerEvent) => void;
}

/** `wanted`: the days that have to be seen; `earliest`: the first of those that may be gone to; `isHeld`: something is in the hand, and the window may go past the last day. */
export function useFrame(scale: TimeScale, { table, cell, wanted, earliest, today, isHeld }: {
  readonly table: RefObject<HTMLDivElement>;
  readonly cell: RefObject<HTMLDivElement>;
  readonly wanted: Range;
  readonly earliest: string | undefined;
  readonly today: string;
  readonly isHeld: boolean;
}): Frame {
  const wide = useWide(cell);
  const hand = useHand();
  const [kept, setKept] = useState({ range: wanted, rounds: scale.rounds });
  const range = kept.rounds === scale.rounds && stillHolds(kept.range, wanted) ? kept.range : wanted;
  if (range !== kept.range || kept.rounds !== scale.rounds) setKept({ range, rounds: scale.rounds });
  const views = useMemo(() => viewsOf(range, today, Math.max(1, wide), earliest === undefined ? [] : [earliest]), [range, today, wide, earliest]);

  const { show, tell, view } = scale;
  const looked = view === 'home' ? views.home : view === 'whole' ? views.whole : view;
  const px = Math.min(views.most, Math.max(views.least, looked.px));
  const { first: begins, days } = views.room;
  const first = daysTo(ZERO, begins);
  const all = Math.round(days * px);
  const pan = Math.round(Math.min(isHeld ? Infinity : Math.max(0, all - wide), Math.max(0, (looked.left - first) * px)));
  const axis = useMemo<Axis>(() => ({ first: begins, days, px }), [begins, days, px]);
  const now = xOf(axis, today);
  useLayoutEffect(() => {
    if (wide > 0) tell({ px, least: views.least, most: views.most, left: first + pan / px, days: wide / px, today: daysTo(ZERO, today) + 0.5 });
  }, [tell, px, views, first, pan, wide, today]);
  useLayoutEffect(() => () => tell(null), [tell]);
  // On every film, and not as a variable on the table: the browser would count the style of everything in it anew. After every render, for the rows that have just come.
  useLayoutEffect(() => table.current?.querySelectorAll<HTMLElement>('[data-timeline-film]').forEach((film) => (film.style.translate = `${-pan}px 0`)));
  const ticks = wide > 0 ? ticksOf(axis, pan, wide).map((k) => ({ ...k, x: k.x - pan })) : [];

  const showFrom = (x: number) => show({ px, left: first + x / px });
  const slide = (x: number) => showFrom(Math.min(Math.max(0, all - wide), Math.max(0, x)));
  const wheel = (e: WheelEvent): boolean => {
    const box = cell.current?.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      // Over the names of the milestones there is no day under the pointer: today stays then.
      const x = box && e.clientX >= box.left && e.clientX <= box.right ? e.clientX - box.left : null;
      scale.zoom(Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * -0.0022), x === null ? undefined : first + (pan + x) / px);
      return true;
    }
    const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (by === 0) return false;
    slide(pan + (e.deltaMode === 1 ? by * 16 : by));
    return true;
  };
  /** The empty scale. */
  const takeScale = (event: PointerEvent) => {
    const at = event.target as Element;
    if (event.pointerType === 'touch' || at.closest('[data-timeline-scale]') === null || at.closest('button, input, [data-timeline-take], [data-timeline-fresh]') !== null) return;
    hand(event, {
      move: ({ x }) => {
        slide(pan + event.clientX - x);
        return false;
      },
      drop: () => undefined,
      back: () => slide(pan),
    });
  };
  return { axis, now, pan, wide, ticks, showFrom, slide, wheel, takeScale };
}

/** The width of the column with the scale. */
function useWide(cell: RefObject<HTMLDivElement>): number {
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    const el = cell.current;
    if (!el) return;
    setWide(el.clientWidth);
    const watch = new ResizeObserver(() => setWide(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [cell]);
  return wide;
}

/** So wide the names can be, and so much one press of a key changes. */
const [NARROWEST, WIDEST, KEY] = [200, 640, 16];
/** `names`: over the first two columns. */
export function Head({ cell, names, frame, title, onTitle, children }: {
  readonly cell: RefObject<HTMLDivElement>;
  readonly names: readonly [string, string];
  readonly frame: Frame;
  readonly title: number;
  readonly onTitle: (wide: number, isDone: boolean) => void;
  readonly children: ReactNode;
}) {
  const { ticks, now, pan, wide } = frame;
  const word = t('today', 'сегодня');
  const at = now - pan;
  const hand = useHand();
  const fit = (wide: number) => Math.round(Math.min(WIDEST, Math.max(NARROWEST, wide)));
  const takeEdge = (event: PointerEvent) => {
    event.stopPropagation();
    const from = event.clientX;
    let next = title;
    hand(event, {
      move: ({ x }) => {
        onTitle((next = fit(title + x - from)), false);
        return false;
      },
      drop: () => onTitle(next, true),
      back: () => onTitle(title, false),
    });
  };
  const byKeys = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -KEY, ArrowRight: KEY }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    onTitle(fit(title + by), true);
  };
  return (
    <div role="rowgroup" className={styles.head}>
      <div role="row">
        <div role="columnheader">
          {names[0]}
          <span
            role="separator"
            aria-orientation="vertical"
            aria-label={t('Width of the names', 'Ширина названий')}
            aria-valuenow={title}
            aria-valuemin={NARROWEST}
            aria-valuemax={WIDEST}
            tabIndex={0}
            className={styles.edge}
            data-timeline-edge=""
            title={t('Pull to give the names more room', 'Потяните, чтобы дать названиям больше места')}
            onPointerDown={takeEdge}
            onKeyDown={byKeys}
          />
        </div>
        <div role="columnheader">{names[1]}</div>
        <div role="columnheader">
          {t('In time?', 'Успеваем?')}
          <CtbFieldInfo label={t('Forecast', 'Прогноз')} meaning={forecastHint()} />
        </div>
        <div role="columnheader" aria-label={t('Date', 'Дата')} ref={cell} className={styles.scale} data-timeline-scale="">
          {labelsOf(ticks, at, widthOf(word) + 12, wide).map((l) => (
            <span key={`${l.kind}:${l.x}`} className={styles.label} data-kind={l.kind} style={{ insetInlineStart: l.x }} aria-hidden="true">
              {l.text}
            </span>
          ))}
          {at < 0 || at > wide ? null : (
            <span className={styles.todayTag} style={{ insetInlineStart: at }} aria-hidden="true">
              {word}
            </span>
          )}
        </div>
        <div role="columnheader" aria-label={t('Actions', 'Действия')} className={styles.more}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The first Saturday of the window, or the one before it: the shades of the weekends are one background that is moved to it. */
function xOfSaturday(axis: Axis, pan: number): number {
  const day = dayAt(axis, pan);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return (daysTo(axis.first, day) - ((weekday + 1) % 7)) * axis.px - pan;
}

/** The months, the weeks, the weekends, what is behind and today: drawn once for all the rows, from the head to the last of them. */
export function Lines({ frame: { ticks, now: today, wide, axis, pan } }: { readonly frame: Frame }) {
  const [px, now, saturday] = [axis.px, today - pan, xOfSaturday(axis, pan)];
  return (
    <div className={styles.lines} aria-hidden="true">
      <div>
        {px >= WEEKENDS_FROM ? <i data-kind="weekends" style={{ backgroundSize: `${7 * px}px 100%`, backgroundPositionX: saturday, '--weekend': `${2 * px}px` } as CSSProperties} /> : null}
        {now > 0 ? <i data-kind="past" style={{ inlineSize: Math.min(now, wide) }} /> : null}
        {ticks.filter((k) => k.x > 0 && k.x < wide).map((k) => (
          <i key={`${k.kind}:${k.x}`} data-kind={k.kind} style={{ insetInlineStart: k.x }} />
        ))}
        {now >= 0 && now <= wide ? <i data-kind="today" style={{ insetInlineStart: now }} /> : null}
      </div>
    </div>
  );
}
