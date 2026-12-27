// The timeline as a table: its fourth column is a scale of days. Lines of the months and of today go through all the rows, a staircase goes from node to node.
//
// BY HAND: a node is carried to another day, a card to another milestone, the empty scale sideways. While a node is carried the scale stays as it is and only the tried days
// change; at the edge of the window it goes on by itself, so that a date can go further than what is seen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, PointerEvent, ReactNode, RefObject } from 'react';
import { CtbFieldInfo, CtbIcon } from '../../design-system';
import { LIMITS, goesOn, milestoneOf } from '../../domain/board';
import type { Board, Card, Milestone } from '../../domain/board';
import type { Forecast } from '../../domain/outlook';
import { dayOfMilestone, dayPlus, daysTo } from '../../domain/timeline';
import { lang, t } from '../../i18n';
import kanban from '../Kanban.module.css';
import { daysOf, firstDays } from './plan';
import type { Plan, Stop } from './plan';
import { dayAt, labelsOf, rangeOf, spanOf, stillHolds, ticksOf, xOf } from './scale';
import type { Axis, Label, Range, Tick } from './scale';
import { CardRow, EARLIER, FoldRow, Group, LOOSE, acceptedOf, sideFor } from './TimelineRows';
import type { Does, Hands, Seen, Sheet } from './TimelineRows';
import type { TimeScale } from './useTimeScale';
import { pull, useHand } from './useHand';
import type { Point } from './useHand';
import type { Trying } from './useTrial';
import { dayLong, dayShort, forecastCell, forecastHint, shiftWords } from './words';
import styles from './Timeline.module.css';

/** The window of the scale is kept in days from here: it stays where it is when the scale begins with another day. */
const ZERO = '1970-01-01';
/** A node that is moved by the keys stays so far from the edge of the window. */
const EDGE = 48;
/** How fast the page goes on under a hand at its edge, in pixels a millisecond: a day can still be met, and three hundred rows do not take a minute. */
const [SIDEWAYS, DOWN] = [0.2, 0.8];

interface Carried {
  readonly card: Card;
  /** The milestone under the pointer that takes it, or LOOSE; `null`: it cannot be put here. */
  readonly over: string | null;
  readonly at: Point;
  /** Let go, and not written yet. */
  readonly put?: boolean;
}

export interface TimelineTableProps {
  readonly board: Board;
  readonly plan: Plan;
  readonly today: string;
  /** The forecasts as they are, and with the days that are tried now. */
  readonly calm: ReadonlyMap<string, Forecast>;
  readonly said: ReadonlyMap<string, Forecast>;
  /** Which rows are unfolded. */
  readonly open: Pick<ReadonlySet<string>, 'has'>;
  readonly lead: boolean;
  readonly scale: TimeScale;
  readonly trying: Trying;
  readonly held: (card: string) => boolean;
  /** Whose words have just been copied: a milestone, or `''` for the whole plan. */
  readonly copied: string | null;
  readonly does: Does;
  readonly reach: (m: Milestone) => void;
  /** `null`: the menu of the whole plan. */
  readonly menu: (m: Milestone | null, anchor: Element) => void;
  readonly move: (card: Card, milestone: string | null) => Promise<void>;
  /** What scrolls. */
  readonly page: RefObject<HTMLDivElement>;
}

export function TimelineTable({ board, plan, today, calm, said, open, lead, scale, trying, held, copied, does, reach, menu, move, page }: TimelineTableProps) {
  const { trial } = trying;
  const table = useRef<HTMLDivElement>(null);
  const cell = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const wide = useWide(cell);
  const hand = useHand();
  const [carried, setCarried] = useState<Carried | null>(null);

  const showEarlier = plan.earlier.length > 0 && open.has(EARLIER);
  const stops = showEarlier ? plan.all : plan.stops;

  // ---- the days of the scale. Those that are tried are not among them, or the scale would go away from under the hand.
  const wanted = useMemo(() => {
    // Of all the cards, and not only of those that are unfolded: the scale would go sideways under the eyes with every press on a row.
    const cards = stops.flatMap((s) => s.cards);
    const late = [...calm.values()].flatMap((f) => (f.late ? [f.likely, f.safe] : [])).filter((day) => day !== null);
    return rangeOf([...stops.flatMap(daysOf), ...late, ...firstDays(cards), ...(open.has(LOOSE) ? firstDays(plan.loose) : [])], today);
  }, [stops, plan, open, calm, today]);
  const [kept, setKept] = useState({ range: wanted, rounds: scale.rounds });
  const range: Range = kept.rounds === scale.rounds && stillHolds(kept.range, wanted) ? kept.range : wanted;
  if (range !== kept.range || kept.rounds !== scale.rounds) setKept({ range, rounds: scale.rounds });

  const { show, tell, view } = scale;
  const fitted = wide / range.days;
  const px = Math.max(fitted, view?.px ?? 0);
  const first = daysTo(ZERO, range.first);
  const all = Math.round(range.days * px);
  const pan = Math.round(Math.min(trial === null ? Math.max(0, all - wide) : Infinity, Math.max(0, ((view?.left ?? first) - first) * px)));
  const axis = useMemo<Axis>(() => ({ ...range, px }), [range, px]);
  const now = xOf(axis, today);
  const seen: Seen = { from: pan, wide };
  useLayoutEffect(() => {
    if (wide > 0) tell({ px, fitted, left: first + pan / px, days: wide / px, today: daysTo(ZERO, today) + 0.5 });
  }, [tell, px, fitted, first, pan, wide, today]);
  useLayoutEffect(() => () => tell(null), [tell]);
  // On every film, and not as a variable on the table: the browser would count the style of everything in it anew. After every render, for the rows that have just come.
  useLayoutEffect(() => table.current?.querySelectorAll<HTMLElement>('[data-timeline-film]').forEach((film) => (film.style.translate = `${-pan}px 0`)));
  /** The scale was whole when a date was taken; it is whole again when that is over. */
  const wasWhole = useRef(false);
  useLayoutEffect(() => {
    if (trial !== null || !wasWhole.current) return;
    wasWhole.current = false;
    show(null);
  }, [trial, show]);

  const hasForecast = plan.all.some((s) => (s.standing === 'accepted' && lead) || forecastCell(calm.get(s.m.id), s.parts.open.length, today) !== '');
  const [language, pauses] = [lang(), board.timeline?.pauses];
  const sheet = useMemo<Sheet>(
    () => ({
      axis,
      today,
      now,
      // One without an end has lasted until now; how long it will last nobody knows.
      pauses: (pauses ?? []).filter((p) => p.to !== undefined || p.from <= today).map((p) => ({ ...spanOf(axis, p.from, p.to ?? today), ...(p.to === undefined ? { wide: now - spanOf(axis, p.from, today).x } : {}), hint: `${t('Pause', 'Пауза')}: ${p.reason}` })),
      forecast: hasForecast,
      lang: language,
    }),
    [axis, today, now, pauses, hasForecast, language],
  );
  const ticks = wide > 0 ? ticksOf(axis, pan, wide).map((k) => ({ ...k, x: k.x - pan })) : [];

  // ---- where everything stands, with the days that are tried
  const tried = new Map(trial?.moves.map((x) => [x.id, x.to]));
  const dayNow = (m: Milestone): string => tried.get(m.id) ?? dayOfMilestone(m);
  const way = stops.filter((s) => s.standing !== 'cancelled');
  const lineTo = (s: Stop | undefined) => (s === undefined ? null : s.standing === 'reached' ? 'walked' : 'ahead');

  // ---- by hand
  const showFrom = (x: number) => show({ px, left: first + x / px });
  const slide = (x: number) => showFrom(Math.min(all - wide, Math.max(0, x)));
  const furthest = dayPlus(today, LIMITS.yearsAhead * 365);
  const clamp = (day: string): string => (day < today ? today : day > furthest ? furthest : day);

  const takeNode = (event: PointerEvent, m: Milestone) => {
    if (trial !== null || cell.current === null) return;
    const box = cell.current.getBoundingClientRect();
    // It is held where it was taken, and does not jump under the pointer.
    const grab = event.clientX - box.left + pan - xOf(axis, m.due);
    let [from, to] = [pan, m.due];
    hand(event, {
      move: ({ x }, ms) => {
        wasWhole.current = view === null;
        const on = pull(x, box.left, box.right);
        if (on !== 0) showFrom((from = Math.max(0, from + on * ms * SIDEWAYS)));
        to = clamp(dayAt(axis, x - box.left + from - grab));
        trying.tryOn(m, to, 'hand');
        return on !== 0;
      },
      drop: () => trying.put(m, to),
      back: () => {
        show(view);
        trying.letGo();
      },
    });
  };
  const keys = (event: KeyboardEvent, m: Milestone) => {
    const mine = trial?.by === 'keys' && trial.id === m.id;
    const day = (mine ? trial.moves[0]?.to : undefined) ?? m.due;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      if (trial !== null && !mine) return;
      if (!mine) wasWhole.current = view === null;
      const to = clamp(dayPlus(day, event.shiftKey ? 7 * by : by));
      trying.tryOn(m, to, 'keys');
      const x = xOf(axis, to);
      if (x < pan + EDGE || x > pan + wide - EDGE) showFrom(Math.max(0, x - wide / 2));
    } else if (mine && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') trying.put(m, day);
      else trying.letGo();
    }
  };

  const takeCard = (event: PointerEvent, card: Card) => {
    // A finger scrolls the page.
    if (event.pointerType === 'touch' || carried !== null) return;
    const from = milestoneOf(board, card.milestone);
    // Out of one that is over it goes only through its menu: there is no way back into it, and a hand slips.
    if (from !== undefined && !goesOn(from)) return;
    const home = from?.id ?? LOOSE;
    const under = ({ x, y }: Point): string | null => {
      const id = document.elementFromPoint(x, y)?.closest('[data-timeline-group]')?.getAttribute('data-timeline-group') ?? null;
      return id === null || id === home || (id !== LOOSE && !goesOn(milestoneOf(board, id))) ? null : id;
    };
    hand(event, {
      move: (at, ms) => {
        const over = under(at);
        setCarried((was) => (was !== null && was.over === over ? was : { card, over, at }));
        if (chip.current) chip.current.style.translate = `${at.x}px ${at.y}px`;
        const box = page.current?.getBoundingClientRect();
        const on = box ? pull(at.y, box.top, box.bottom) : 0;
        page.current?.scrollBy(0, on * ms * DOWN);
        return on !== 0;
      },
      drop: (at) => {
        const over = under(at);
        if (over === null) return setCarried(null);
        setCarried({ card, over, at, put: true });
        void move(card, over === LOOSE ? null : over).then(() => setCarried(null));
      },
      back: () => setCarried(null),
    });
  };
  /** The keyboard may come to a node that is out of the window. */
  const showNode = (event: FocusEvent) => {
    const m = milestoneOf(board, event.target.getAttribute('data-timeline-node'));
    const x = m === undefined ? pan : xOf(axis, m.due);
    if (x < pan || x > pan + wide) slide(x - wide / 2);
  };
  /** The empty scale, when not all of it is seen. */
  const takeScale = (event: PointerEvent) => {
    const at = event.target as Element;
    if (event.pointerType === 'touch' || all <= wide || at.closest('[data-timeline-scale]') === null || at.closest('button, [data-timeline-take]') !== null) return;
    hand(event, {
      move: ({ x }) => {
        slide(pan + event.clientX - x);
        return false;
      },
      drop: () => undefined,
      back: () => slide(pan),
    });
  };

  // The rows get the same functions on every render, and are not drawn anew because of them.
  const latest = useRef<{ readonly hands: Hands; readonly wheel: (by: number) => boolean } | null>(null);
  useLayoutEffect(() => {
    latest.current = {
      hands: { takeNode, keys, takeCard, reach, menu, leave: () => (trial?.by === 'keys' ? trying.letGo() : undefined), ask: (m) => (trial?.by === 'server' ? undefined : trying.ask({ kind: 'shift', id: m.id })) },
      wheel: (by) => {
        if (all > wide) slide(pan + by);
        return all > wide;
      },
    };
  });
  const hands = useMemo<Hands | null>(
    () =>
      !lead
        ? null
        : {
            takeNode: (e, m) => latest.current?.hands.takeNode(e, m),
            keys: (e, m) => latest.current?.hands.keys(e, m),
            leave: () => latest.current?.hands.leave(),
            ask: (m) => latest.current?.hands.ask(m),
            reach: (m) => latest.current?.hands.reach(m),
            menu: (m, anchor) => latest.current?.hands.menu(m, anchor),
            takeCard: (e, card) => latest.current?.hands.takeCard(e, card),
          },
    [lead],
  );
  useEffect(() => {
    const el = table.current;
    if (!el) return;
    // Not through React: it listens passively, and the browser would go to the page before.
    const onWheel = (e: WheelEvent) => {
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (by !== 0 && latest.current?.wheel(e.deltaMode === 1 ? by * 16 : by)) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const home = carried === null ? null : (milestoneOf(board, carried.card.milestone)?.id ?? LOOSE);
  const [over, inHand] = [carried?.over ?? null, carried?.card ?? null];
  const loose = plan.loose.length + (over === LOOSE ? 1 : 0) - (over !== null && home === LOOSE ? 1 : 0);
  const moved = trial?.moves.find((x) => x.id === trial.id);

  return (
    <>
      <div
        ref={table}
        role="table"
        aria-label={t('Milestones and their days', 'Контрольные точки и их дни')}
        className={styles.table}
        data-forecast={hasForecast ? '' : undefined}
        data-wider={all > wide ? '' : undefined}
        data-past={pan > 0 ? '' : undefined}
        data-carrying={trial?.by === 'hand' ? 'node' : inHand !== null && !carried?.put ? 'card' : undefined}
        style={{ '--now': `${now}px` } as CSSProperties}
        onPointerDown={takeScale}
        onFocus={showNode}
      >
        <Head cell={cell} labels={labelsOf(ticks, now - pan, t('today', 'сегодня'), wide)} forecast={hasForecast}>
          {lead ? (
            <button type="button" className={kanban.rowMenu} aria-label={t('Actions with the plan', 'Действия с планом')} aria-haspopup="menu" data-timeline-menu="" onClick={(e) => menu(null, e.currentTarget)}>
              <CtbIcon name={copied === '' ? 'check' : 'more'} size="sm" />
            </button>
          ) : null}
        </Head>
        <div className={styles.body}>
          <Lines ticks={ticks} now={now - pan} wide={wide} />
          {plan.earlier.length > 0 ? (
            <div role="rowgroup">
              <FoldRow row={EARLIER} title={t('Reached earlier:', 'Пройдено раньше:')} count={plan.earlier.length} open={showEarlier} sheet={sheet} does={does} />
            </div>
          ) : null}
          {stops.map((s) => {
            const [id, i] = [s.m.id, way.indexOf(s)];
            const before = i > 0 ? way[i - 1] : undefined;
            const from = before ? xOf(axis, dayNow(before.m)) : null;
            const day = dayNow(s.m);
            const text = dayShort(day, today);
            return (
              <Group
                key={id}
                stop={s}
                sheet={sheet}
                said={said.get(id)}
                day={day}
                text={text}
                side={sideFor(s.m, day, text, from, sheet, seen)}
                moved={trial?.id === id ? 'held' : tried.has(id) ? 'along' : undefined}
                from={from}
                on={i < 0 ? null : lineTo(way[i + 1])}
                open={open.has(id)}
                openAccepted={open.has(acceptedOf(id))}
                away={home === id ? inHand : null}
                leaving={home === id && over !== null ? inHand : null}
                coming={over === id ? inHand : null}
                held={held}
                copied={copied === id}
                does={does}
                hands={hands}
              />
            );
          })}
          {plan.loose.length > 0 || inHand !== null ? (
            <div role="rowgroup" data-timeline-group={LOOSE}>
              <FoldRow row={LOOSE} title={t('No milestone ·', 'Без точки ·')} count={loose} open={open.has(LOOSE)} drop={over === LOOSE} tried={loose !== plan.loose.length} sheet={sheet} does={does} />
              {open.has(LOOSE) ? plan.loose.map((card) => <CardRow key={card.id} card={card} line={null} ahead={false} away={inHand?.id === card.id} sheet={sheet} does={does} hands={hands} />) : null}
            </div>
          ) : null}
          {sheet.pauses.length > 0 ? (
            <div className={styles.lines} aria-hidden="true">
              <div>
                {sheet.pauses.map((p, i) => (
                  <i key={i} data-kind="pause" style={{ insetInlineStart: p.x - pan, inlineSize: p.wide }} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {carried === null || carried.put ? null : (
        <div ref={chip} className={styles.chip} style={{ translate: `${carried.at.x}px ${carried.at.y}px` }} aria-hidden="true">
          {carried.card.title}
        </div>
      )}
      <span role="status" className={styles.unseen}>
        {moved ? `${dayLong(moved.to, today)}, ${shiftWords(moved.from, moved.to)}` : ''}
      </span>
    </>
  );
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

function Head({ cell, labels, forecast, children }: { readonly cell: RefObject<HTMLDivElement>; readonly labels: readonly Label[]; readonly forecast: boolean; readonly children: ReactNode }) {
  return (
    <div role="rowgroup" className={styles.head}>
      <div role="row">
        <div role="columnheader">{t('Milestone', 'Контрольная точка')}</div>
        <div role="columnheader">{t('Cards', 'Карточки')}</div>
        {forecast ? (
          <div role="columnheader">
            {t('Forecast', 'Прогноз')}
            <CtbFieldInfo label={t('Forecast', 'Прогноз')} meaning={forecastHint()} />
          </div>
        ) : null}
        <div role="columnheader" aria-label={t('Date', 'Дата')} ref={cell} className={styles.scale} data-timeline-scale="">
          {labels.map((l) => (
            <span key={`${l.kind}:${l.x}`} className={styles.label} data-kind={l.kind} style={{ insetInlineStart: l.x }} aria-hidden="true">
              {l.text}
            </span>
          ))}
        </div>
        <div role="columnheader" aria-label={t('Actions', 'Действия')} className={styles.more}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** The months, the weeks and today: drawn once for all the rows, from the head to the last of them. */
function Lines({ ticks, now, wide }: { readonly ticks: readonly Tick[]; readonly now: number; readonly wide: number }) {
  return (
    <div className={styles.lines} aria-hidden="true">
      <div>
        {ticks.filter((k) => k.x > 0 && k.x < wide).map((k) => (
          <i key={`${k.kind}:${k.x}`} data-kind={k.kind} style={{ insetInlineStart: k.x }} />
        ))}
        {now >= 0 && now <= wide ? <i data-kind="today" style={{ insetInlineStart: now }} /> : null}
      </div>
    </div>
  );
}
