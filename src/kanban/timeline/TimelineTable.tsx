// The timeline as a table: its fourth column is a scale of days. Lines of the days and of today go through all the rows, the way goes from node to node.
//
// BY HAND: a node is carried to another day, a card to another turn or another milestone, the days of a card are drawn and pulled, the empty scale goes sideways. While something is
// carried the scale stays as it is and only the tried days change; at the edge of the window it goes on by itself, so that a date can go further than what is seen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, MutableRefObject, PointerEvent, RefObject } from 'react';
import { CtbIcon, CtbTextField } from '../../design-system';
import { LIMITS, goesOn, isAccepted, milestoneOf } from '../../domain/board';
import type { Board, Card, Milestone } from '../../domain/board';
import { layoutOf } from '../../domain/outlook';
import type { Forecast, Laid } from '../../domain/outlook';
import { dayOfMilestone, dayPlus, daysTo, isBegun } from '../../domain/timeline';
import { lang, t } from '../../i18n';
import kanban from '../Kanban.module.css';
import { plansWith, withMoves } from './dialogs';
import { daysOf, firstDays, placeInColumn, plannedDays, queued } from './plan';
import type { Plan, Stop } from './plan';
import { dayAt, rangeOf, spanOf, widthOf, xOf } from './scale';
import type { Axis } from './scale';
import { Head, Lines, useFrame } from './TimelineFrame';
import { CardRow, FoldRow, Group, LOOSE, OFF, PASSED, PassedNodes, acceptedOf, sideFor } from './TimelineRows';
import type { Days, Does, Edge, Hands, Seen, Sheet } from './TimelineRows';
import type { TimeScale } from './useTimeScale';
import { pull, useHand } from './useHand';
import type { Point } from './useHand';
import type { Trying } from './useTrial';
import { stepsOf, verdictOf } from './verdict';
import type { Step } from './verdict';
import { dayLong, dayShort, shiftWords } from './words';
import styles from './Timeline.module.css';

/** A node that is moved by the keys stays so far from the edge of the window. */
const EDGE = 48;
/** How fast the page goes on under a hand at its edge, in pixels a millisecond: a day can still be met, and three hundred rows do not take a minute. */
const [SIDEWAYS, DOWN] = [0.2, 0.8];
const NO_PLANS: ReadonlyMap<string, Days> = new Map();
const NO_STEPS: readonly Step[] = [];

/** Where a card in the hand would come to stand. */
export interface Landing {
  /** The milestone that takes it, or LOOSE. */
  readonly over: string;
  /** What it stands before in its own column (placeInColumn); `undefined`: it stays where it is there. */
  readonly before: string | null | undefined;
  /** At which row, on the screen. */
  readonly mark: { readonly id: string; readonly low: boolean } | null;
}
interface Carried {
  readonly card: Card;
  /** `null`: it cannot be put here. */
  readonly to: Landing | null;
  readonly at: Point;
  /** Let go, and not written yet. */
  readonly put?: boolean;
}
interface Drawn {
  readonly id: string;
  readonly days: Days;
}

/** What the rows ask the page for. */
export interface Asks {
  readonly reach: (m: Milestone) => void;
  readonly menu: (m: Milestone | null, anchor: Element) => void;
  /** Where the milestone goes: the same as the first item of its menu. */
  readonly rename: (id: string | null) => void;
  readonly renamed: (id: string, title: string) => void;
  readonly help: (m: Milestone, step: Step) => void;
  readonly choose: (m: Milestone) => void;
  readonly newCard: (milestone: string | null) => void;
  readonly move: (card: Card, to: Landing) => Promise<void>;
  readonly plan: (card: string, days: Days) => Promise<void>;
  /** The day of a new milestone, and its name when it is written. */
  readonly begin: (day: string | null) => void;
  readonly make: (title: string, day: string) => Promise<boolean>;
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
  /** Something is searched for. */
  readonly isFound: boolean;
  readonly lead: boolean;
  readonly scale: TimeScale;
  readonly trying: Trying;
  readonly held: (card: string) => boolean;
  /** Whose words have just been copied: a milestone, or `''` for the whole plan. */
  readonly copied: string | null;
  readonly does: Does;
  readonly asks: Asks;
  /** Whose name is written anew, whose field for a new card is open, the day of a new milestone. */
  readonly naming: string | null;
  readonly adding: string | null;
  readonly fresh: string | null;
  /** The width of the first column, and how it is remembered. */
  readonly title: number;
  readonly onTitle: (wide: number, isDone: boolean) => void;
  /** What scrolls. */
  readonly page: RefObject<HTMLDivElement>;
  /** The days as they are on the screen, for a press that is not made here. */
  readonly axisRef: MutableRefObject<Axis | null>;
}

export function TimelineTable({ board, plan, today, calm, said, open, isFound, lead, scale, trying, held, copied, does, asks, naming, adding, fresh, title, onTitle, page, axisRef }: TimelineTableProps) {
  const { trial } = trying;
  const table = useRef<HTMLDivElement>(null);
  const cell = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const hand = useHand();
  const [carried, setCarried] = useState<Carried | null>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);

  const showPassed = plan.passed.length > 0 && open.has(PASSED);
  const { stops } = plan;

  // ---- the days of the scale. Those that are tried are not among them, or the scale would go away from under the hand.
  const wanted = useMemo(() => {
    const safe = [...calm.values()].flatMap((f) => [f.likely, f.safe]).filter((day) => day !== null);
    return rangeOf([...plan.all.flatMap(daysOf), ...safe], today);
  }, [plan, calm, today]);
  // Of all the cards, and not only of those that are unfolded: the scale would go sideways under the eyes with every press on a row.
  const others = useMemo(() => [...plan.all.flatMap((s) => [...firstDays(s.cards), ...plannedDays(s.cards)]), ...firstDays(plan.loose), ...plannedDays(plan.loose)].sort(), [plan]);
  const frame = useFrame(scale, { table, cell, wanted, earliest: others[0], today, isHeld: trial !== null || drawn !== null });
  const { axis, now, pan, wide, showFrom, slide, takeScale } = frame;
  axisRef.current = axis;
  const seen: Seen = { from: pan, wide };
  const [language, pauses] = [lang(), board.timeline?.pauses];
  const sheet = useMemo<Sheet>(
    () => ({
      axis,
      today,
      now,
      // One without an end has lasted until now; how long it will last nobody knows.
      pauses: (pauses ?? []).filter((p) => p.to !== undefined || p.from <= today).map((p) => ({ ...spanOf(axis, p.from, p.to ?? today), ...(p.to === undefined ? { wide: now - spanOf(axis, p.from, today).x } : {}), hint: `${t('Pause', 'Пауза')}: ${p.reason}` })),
      lang: language,
    }),
    [axis, today, now, pauses, language],
  );

  // ---- where everything stands, with the days that are tried
  const moves = trial?.moves;
  const tried = new Map(moves?.map((x) => [x.id, x.to]));
  const dayNow = (m: Milestone): string => tried.get(m.id) ?? dayOfMilestone(m);
  const plans = useMemo(() => {
    const along = moves?.length ? plansWith(board, moves, today) : NO_PLANS;
    return drawn === null ? along : new Map([...along, [drawn.id, drawn.days]]);
  }, [board, moves, today, drawn]);
  /** Where the layout puts the cards, with all that is tried now. While it says the same of a card, and of all of them, that is the same object: a row is drawn anew only when its days are others. */
  const lastLaid = useRef<ReadonlyMap<string, Laid>>(new Map());
  const laid = useMemo(() => {
    const was = lastLaid.current;
    const cards = plans.size === 0 ? board.cards : board.cards.map((c) => ((planned) => (planned === undefined ? c : { ...c, planned }))(plans.get(c.id)));
    const now = new Map([...layoutOf({ ...withMoves(board, moves ?? []), cards }, today)].map(([id, x]) => [id, ((old) => (old !== undefined && JSON.stringify(old) === JSON.stringify(x) ? old : x))(was.get(id))]));
    const isSame = now.size === was.size && [...now].every(([id, x]) => was.get(id) === x);
    return (lastLaid.current = isSame ? was : now);
  }, [board, moves, plans, today]);
  /** The days a card has on the scale, whoever has set them. */
  const daysNow = (card: Card): Days | undefined => card.planned ?? ((x) => (x === undefined || x.kind === 'far' ? undefined : { from: x.from, to: x.to }))(laid.get(card.id));
  /** What would help is said while nothing is tried, and stays as it is as long as something is: the rows must not jump under the hand. */
  const steps = useMemo(() => {
    if (!lead) return new Map<string, readonly Step[]>();
    return new Map(
      plan.stops
        .filter((s) => open.has(s.m.id) && verdictOf(s.m, s.standing, calm.get(s.m.id), today, lead)?.needsHelp)
        .map((s) => [s.m.id, stepsOf(board, s.m, s.parts, today)]),
    );
  }, [board, plan, open, calm, today, lead]);
  const lastPassed = plan.passed.at(-1);

  // ---- by hand
  const furthest = dayPlus(today, LIMITS.yearsAhead * 365);
  const clamp = (day: string): string => (day < today ? today : day > furthest ? furthest : day);
  /** A date that waits for its cause is moved on by the hand; anything else waits until it is told. */
  const isBusy = (m: Milestone | null): boolean => trial !== null && !(trial.by === 'bar' && trial.id === m?.id);

  /** Follows the pointer over the days, and goes on at the edges of the window. `set`: another day, or the end of it. */
  const overDays = (event: PointerEvent, from: string, set: (day: string) => void, put: () => void, back: () => void) => {
    if (cell.current === null) return;
    const box = cell.current.getBoundingClientRect();
    // It is held where it was taken, and does not jump under the pointer.
    const grab = event.clientX - box.left + pan - xOf(axis, from);
    let left = pan;
    hand(event, {
      move: ({ x }, ms) => {
        const on = pull(x, box.left, box.right);
        if (on !== 0) showFrom((left = Math.max(0, left + on * ms * SIDEWAYS)));
        set(dayAt(axis, x - box.left + left - grab));
        return on !== 0;
      },
      drop: put,
      back: () => {
        scale.show(scale.view);
        back();
      },
    });
  };
  const takeNode = (event: PointerEvent, m: Milestone) => {
    if (isBusy(m)) return;
    event.stopPropagation();
    let to = dayNow(m);
    overDays(event, to, (day) => trying.tryOn(m, (to = clamp(day)), 'hand'), () => trying.put(m, to), trying.letGo);
  };
  const keys = (event: KeyboardEvent, m: Milestone) => {
    const mine = trial?.by === 'keys' && trial.id === m.id;
    const day = (trial?.id === m.id ? trial.moves.find((x) => x.id === m.id)?.to : undefined) ?? m.due;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      if (!mine && isBusy(m)) return;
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

  /** Days of a card that somebody has pulled to a place where they cannot be. */
  const inOrder = (card: Card, was: Days, edge: Edge, by: number): Days => {
    if (edge === 'to' || isBegun(card)) return { from: was.from, to: [dayPlus(was.to, by), was.from, today].sort().at(-1) as string };
    const from = clamp(dayPlus(was.from, by));
    return edge === 'from' ? { from: from > was.to ? was.to : from, to: was.to } : { from, to: dayPlus(from, daysTo(was.from, was.to)) };
  };
  const putDays = (card: Card, next: Days) => {
    setDrawn({ id: card.id, days: next });
    void asks.plan(card.id, next).then(() => setDrawn(null));
  };
  const takeDays = (event: PointerEvent, card: Card, edge: Edge) => {
    // A finger scrolls the page.
    if (event.pointerType === 'touch' || isBusy(null) || drawn !== null || cell.current === null) return;
    event.stopPropagation();
    const box = cell.current.getBoundingClientRect();
    const start = clamp(dayAt(axis, event.clientX - box.left + pan));
    const was = daysNow(card) ?? { from: start, to: start };
    let next = was;
    overDays(
      event,
      start,
      (day) => {
        const [a, b] = [start, clamp(day)].sort() as [string, string];
        next = edge === 'new' ? { from: isBegun(card) ? today : a, to: b } : inOrder(card, was, edge, daysTo(start, day));
        setDrawn((now) => (now?.id === card.id && now.days.from === next.from && now.days.to === next.to ? now : { id: card.id, days: next }));
      },
      () => (edge !== 'new' && next.from === was.from && next.to === was.to ? setDrawn(null) : putDays(card, next)),
      () => setDrawn(null),
    );
  };
  const daysByKeys = (event: KeyboardEvent, card: Card) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const was = daysNow(card);
    if (by === undefined || was === undefined || drawn !== null) return;
    event.preventDefault();
    const next = inOrder(card, was, event.shiftKey ? 'to' : 'whole', by);
    if (next.from !== was.from || next.to !== was.to) putDays(card, next);
  };

  /** Where the card would stand if it was let go here; `null`: it stays where it is. */
  const landing = (card: Card, home: string, { x, y }: Point): Landing | null => {
    const under = document.elementFromPoint(x, y);
    const over = under?.closest('[data-timeline-group]')?.getAttribute('data-timeline-group') ?? null;
    if (over === null || (over !== LOOSE && !goesOn(milestoneOf(board, over)))) return null;
    const isHome = over === home;
    if (isAccepted(card.stage) || 'shelf' in card) return isHome ? null : { over, before: undefined, mark: null };
    const queue = queued(board.cards.filter((c) => !isAccepted(c.stage) && c.id !== card.id && (milestoneOf(board, c.milestone)?.id ?? LOOSE) === over));
    const row = under?.closest('[data-timeline-card]');
    const i = queue.findIndex((c) => c.id === row?.getAttribute('data-timeline-card'));
    const box = row?.getBoundingClientRect();
    if (isHome && row?.getAttribute('data-timeline-card') === card.id) return null;
    const isFolded = !open.has(over);
    // Over the head of a milestone it goes to the end of its queue, and there its own place on the board is good enough.
    if (i < 0 || !box || isFolded) return isHome ? null : { over, before: undefined, mark: null };
    const at = y > box.top + box.height / 2 ? i + 1 : i;
    const before = placeInColumn(board, queue, card, at);
    if (isHome && before === undefined) return null;
    const mates = queue.filter((c) => c.stage === card.stage);
    const next = queue.slice(at).find((c) => c.stage === card.stage);
    const mark = next ? { id: next.id, low: false } : mates.length > 0 ? { id: (mates.at(-1) as Card).id, low: true } : null;
    return { over, before, mark };
  };
  const takeCard = (event: PointerEvent, card: Card) => {
    // A finger scrolls the page.
    if (event.pointerType === 'touch' || carried !== null) return;
    const from = milestoneOf(board, card.milestone);
    // Out of one that is over it goes only through its menu: there is no way back into it, and a hand slips.
    if (from !== undefined && !goesOn(from)) return;
    const home = from?.id ?? LOOSE;
    hand(event, {
      move: (at, ms) => {
        const to = landing(card, home, at);
        setCarried((was) => (was !== null && JSON.stringify(was.to) === JSON.stringify(to) ? was : { card, to, at }));
        if (chip.current) chip.current.style.translate = `${at.x}px ${at.y}px`;
        const box = page.current?.getBoundingClientRect();
        const on = box ? pull(at.y, box.top, box.bottom) : 0;
        page.current?.scrollBy(0, on * ms * DOWN);
        return on !== 0;
      },
      drop: (at) => {
        const to = landing(card, home, at);
        if (to === null) return setCarried(null);
        setCarried({ card, to, at, put: true });
        void asks.move(card, to).then(() => setCarried(null));
      },
      back: () => setCarried(null),
    });
  };
  /** The keyboard may come to a node that is out of the window. */
  const showNode = (event: FocusEvent) => {
    const m = milestoneOf(board, event.target.getAttribute('data-timeline-node'));
    if (m === undefined || trial !== null) return;
    const x = xOf(axis, m.due);
    if (x < pan || x > pan + wide) slide(x - wide / 2);
  };

  // The rows get the same functions on every render, and are not drawn anew because of them.
  const latest = useRef<{ readonly hands: Hands; readonly wheel: (e: WheelEvent) => boolean } | null>(null);
  useLayoutEffect(() => {
    latest.current = {
      hands: {
        takeNode,
        keys,
        takeCard,
        takeDays,
        daysByKeys,
        leave: () => (trial?.by === 'keys' ? trying.letGo() : undefined),
        // A press on a date opens its menu: the first things there move it.
        ask: (m, anchor) => (isBusy(null) ? undefined : asks.menu(m, anchor)),
        reach: asks.reach,
        menu: asks.menu,
        rename: asks.rename,
        renamed: asks.renamed,
        help: asks.help,
        choose: asks.choose,
        newCard: asks.newCard,
      },
      wheel: frame.wheel,
    };
  });
  const hands = useMemo<Hands | null>(() => {
    if (!lead) return null;
    const of = <K extends keyof Hands>(name: K) => ((...sent: Parameters<Hands[K]>) => (latest.current?.hands[name] as ((...x: Parameters<Hands[K]>) => void) | undefined)?.(...sent)) as Hands[K];
    return { takeNode: of('takeNode'), keys: of('keys'), leave: of('leave'), ask: of('ask'), reach: of('reach'), menu: of('menu'), takeCard: of('takeCard'), takeDays: of('takeDays'), daysByKeys: of('daysByKeys'), rename: of('rename'), renamed: of('renamed'), help: of('help'), choose: of('choose'), newCard: of('newCard') };
  }, [lead]);
  useEffect(() => {
    const el = table.current;
    if (!el) return;
    // Not through React: it listens passively, and the browser would go to the page before, or make the whole of it larger.
    const onWheel = (e: WheelEvent) => (latest.current?.wheel(e) ? e.preventDefault() : undefined);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const [home, to, inHand] = [carried === null ? null : (milestoneOf(board, carried.card.milestone)?.id ?? LOOSE), carried?.to ?? null, carried?.card ?? null];
  const over = to !== null && to.over !== home ? to.over : null;
  const loose = plan.loose.length + (over === LOOSE ? 1 : 0) - (over !== null && home === LOOSE ? 1 : 0);
  const moved = trial?.moves.find((x) => x.id === trial.id);

  const groupOf = (s: Stop, before: Stop | undefined, goesDown: boolean) => {
    const { id } = s.m;
    const [day, isOff] = [dayNow(s.m), s.standing === 'cancelled'];
    const text = dayShort(day, today);
    // The first way of all begins with the work itself.
    const begun = firstDays(s.cards)[0];
    const from = isOff ? null : before ? xOf(axis, dayNow(before.m)) : Math.min(now, begun === undefined ? now : xOf(axis, begun));
    const m = tried.has(id) ? { ...s.m, due: day } : s.m;
    return (
      <Group
        key={id}
        stop={s}
        sheet={sheet}
        said={said.get(id)}
        verdict={verdictOf(m, s.standing, said.get(id), today, lead)}
        steps={steps.get(id) ?? NO_STEPS}
        day={day}
        text={text}
        side={sideFor(s.m, day, text, sheet, seen)}
        moved={trial?.id === id ? 'held' : tried.has(id) ? 'along' : undefined}
        from={from}
        up={before !== undefined}
        on={goesDown}
        open={open.has(id)}
        openAccepted={open.has(acceptedOf(id))}
        plans={plans}
        laid={laid}
        away={home === id ? inHand : null}
        leaving={home === id && over !== null ? inHand : null}
        coming={over === id ? inHand : null}
        mark={to?.over === id ? to.mark : null}
        naming={naming}
        adding={adding === id}
        held={held}
        copied={copied === id}
        does={does}
        hands={hands}
      />
    );
  };

  return (
    <>
      <div
        ref={table}
        role="table"
        aria-label={t('Milestones and their days', 'Контрольные точки и их дни')}
        className={styles.table}
        data-past={pan > 0 ? '' : undefined}
        data-carrying={trial?.by === 'hand' || drawn !== null ? 'node' : inHand !== null && !carried?.put ? 'card' : undefined}
        style={{ '--now': `${now}px`, '--title': `${title}px` } as CSSProperties}
        onPointerDown={takeScale}
        onFocus={showNode}
      >
        <Head cell={cell} names={[t('Milestone', 'Контрольная точка'), t('Accepted', 'Принято')]} frame={frame} title={title} onTitle={onTitle}>
          {lead ? (
            <button type="button" className={kanban.rowMenu} aria-label={t('Actions with the plan', 'Действия с планом')} aria-haspopup="menu" data-timeline-menu="" onClick={(e) => asks.menu(null, e.currentTarget)}>
              <CtbIcon name={copied === '' ? 'check' : 'more'} size="sm" />
            </button>
          ) : null}
        </Head>
        <div className={styles.body}>
          <Lines frame={frame} />
          {plan.passed.length > 0 ? (
            <div role="rowgroup">
              <FoldRow row={PASSED} title={t('Reached ·', 'Пройдено ·')} count={plan.passed.length} open={showPassed} sheet={sheet} does={does}>
                {showPassed ? null : <PassedNodes stops={plan.passed} sheet={sheet} goesDown={stops.length > 0} />}
              </FoldRow>
            </div>
          ) : null}
          {showPassed ? plan.passed.map((s, i) => groupOf(s, plan.passed[i - 1], i + 1 < plan.passed.length || stops.length > 0)) : null}
          {stops.map((s, i) => groupOf(s, s.standing === 'cancelled' ? undefined : i > 0 ? stops[i - 1] : lastPassed, s.standing !== 'cancelled' && i + 1 < stops.length && stops[i + 1]?.standing !== 'cancelled'))}
          {hands !== null && !isFound ? <Fresh day={fresh} sheet={sheet} asks={asks} /> : null}
          {plan.loose.length > 0 || inHand !== null ? (
            <div role="rowgroup" data-timeline-group={LOOSE}>
              <FoldRow row={LOOSE} title={t('No milestone ·', 'Без точки ·')} count={loose} open={open.has(LOOSE)} drop={over === LOOSE} tried={loose !== plan.loose.length} sheet={sheet} does={does} />
              {open.has(LOOSE)
                ? plan.loose.map((card) => (
                    <CardRow
                      key={card.id}
                      card={card}
                      turn={undefined}
                      line={undefined}
                      due={undefined}
                      planned={plans.get(card.id) ?? card.planned}
                      laid={laid.get(card.id)}
                      away={inHand?.id === card.id}
                      mark={to?.over === LOOSE && to.mark?.id === card.id ? (to.mark.low ? 'low' : 'top') : undefined}
                      naming={naming === card.id}
                      sheet={sheet}
                      does={does}
                      hands={hands}
                    />
                  ))
                : null}
            </div>
          ) : null}
          {plan.off.length > 0 ? (
            <div role="rowgroup">
              <FoldRow row={OFF} title={t('Cancelled ·', 'Отменено ·')} count={plan.off.length} open={open.has(OFF)} sheet={sheet} does={does} />
            </div>
          ) : null}
          {open.has(OFF) ? plan.off.map((s) => groupOf(s, undefined, false)) : null}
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

/** The row in which a new milestone is made: a press on the day it is needed by, and its name. */
function Fresh({ day, sheet, asks }: { readonly day: string | null; readonly sheet: Sheet; readonly asks: Asks }) {
  const { axis, today, now } = sheet;
  const [over, setOver] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const isOpen = day !== null;
  useEffect(() => {
    if (!isOpen) return setTitle('');
    form.current?.scrollIntoView({ block: 'nearest' });
  }, [isOpen]);
  // Another press on the scale is another day for the same words.
  useEffect(() => {
    if (day !== null) form.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [day]);
  const dayUnder = (e: PointerEvent): string | null => {
    const film = e.currentTarget.querySelector('[data-timeline-film]');
    const at = film === null ? '' : dayAt(axis, e.clientX - film.getBoundingClientRect().left);
    return at < today ? null : at;
  };
  const send = async () => {
    if (day === null || title.trim() === '' || saving) return;
    setSaving(true);
    const isMade = await asks.make(title.trim(), day);
    setSaving(false);
    if (isMade) asks.begin(null);
  };
  const shown = day ?? over;
  const hint = isOpen ? t('press another day to change it', 'нажмите другой день, чтобы изменить') : t('press the day the result is needed by', 'нажмите на день, к которому нужен результат');
  return (
    <div role="row" className={styles.row} data-fresh="" data-open={isOpen ? '' : undefined}>
      <div role="cell" className={styles.title}>
        {day === null ? (
          <button type="button" className={styles.fold} data-inner="" data-timeline-new="" onClick={() => asks.begin(dayPlus(today, 14))}>
            <CtbIcon name="plus" size="sm" />
            <span className={styles.name}>{t('New milestone', 'Новая точка')}</span>
          </button>
        ) : (
          <form
            ref={form}
            className={styles.rename}
            data-timeline-fresh-form=""
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              asks.begin(null);
            }}
          >
            <CtbTextField label={t(`What will be ready by ${dayLong(day, today)}`, `Что будет готово к ${dayLong(day, today)}`)} labelHidden placeholder={t(`What will be ready by ${dayLong(day, today)}?`, `Что будет готово к ${dayLong(day, today)}?`)} value={title} onChange={setTitle} />
          </form>
        )}
      </div>
      <div role="cell" className={styles.freshKeys}>
        {isOpen ? (
          <>
            <button type="button" className={styles.link} disabled={title.trim() === '' || saving} onClick={() => void send()}>
              {t('Set it', 'Поставить')}
            </button>
            <button type="button" className={styles.link} onClick={() => asks.begin(null)}>
              {t('Cancel', 'Отмена')}
            </button>
          </>
        ) : null}
      </div>
      <div
        role="cell"
        className={styles.scale}
        data-timeline-scale=""
        data-timeline-fresh=""
        onPointerMove={(e) => setOver(e.pointerType === 'touch' ? null : dayUnder(e))}
        onPointerLeave={() => setOver(null)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const at = dayUnder(e);
          if (at === null) return;
          // The field takes the focus, and the release of this press must not take it away.
          e.preventDefault();
          asks.begin(at);
        }}
      >
        <div className={styles.film} data-timeline-film="">
          {shown === null ? null : (
            <>
              <span className={styles.node} data-moved={isOpen ? 'held' : 'along'} style={{ insetInlineStart: xOf(axis, shown) }} />
              <span className={styles.day} data-moved="held" data-side="right" style={{ insetInlineStart: xOf(axis, shown) }}>
                {dayShort(shown, today)}
              </span>
            </>
          )}
          {shown === null || (isOpen && over === null) ? (
            <span className={styles.hint} data-always="" style={{ insetInlineStart: isOpen && day !== null ? xOf(axis, day) + widthOf(dayShort(day, today)) + 32 : now + 14 }}>
              {hint}
            </span>
          ) : null}
        </div>
      </div>
      <div role="cell" />
    </div>
  );
}
