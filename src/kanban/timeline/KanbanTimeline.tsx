// The timeline: milestones on a scale of days, and under each of them its cards. A milestone and its date are set by hand, everything else draws itself from the moves of the
// cards. In a narrow window the same milestones go from top to bottom (TimelinePath.tsx).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { CtbEmptyState } from '../../design-system';
import { goesOn, milestoneOf } from '../../domain/board';
import type { Milestone } from '../../domain/board';
import { forecastsOf } from '../../domain/outlook';
import type { Forecast } from '../../domain/outlook';
import { t } from '../../i18n';
import { OPEN_TAB, keepFocus, milestoneMenuOf } from '../focus';
import { useKanban } from '../KanbanProvider';
import { finds } from '../view';
import { withMoves } from './dialogs';
import type { Command } from './past';
import { firstOpen, planOf } from './plan';
import { NARROW, readTitle, useRoom, writeTitle } from './room';
import { dayAt } from './scale';
import type { Axis } from './scale';
import { TimelineBar } from './TimelineBar';
import { TimelineDialogs } from './TimelineDialogs';
import { TimelineEmpty } from './TimelineEmpty';
import { TimelineLegend } from './TimelineLegend';
import { TimelineMenu } from './TimelineMenu';
import type { Asked, TimelineMenuHandle } from './TimelineMenu';
import { TimelinePath } from './TimelinePath';
import { LOOSE, OFF, PASSED } from './TimelineRows';
import type { Does } from './TimelineRows';
import { TimelineTable } from './TimelineTable';
import type { Asks } from './TimelineTable';
import { useDeskKeys } from './useDesk';
import type { Desk } from './useDesk';
import { useTrial } from './useTrial';
import { letterOf, letterOfAll } from './words';
import styles from './Timeline.module.css';

const NONE: ReadonlySet<string> = new Set();
/** While something is searched for, all that was found is unfolded. */
const EVERYTHING = { has: () => true };

/** `calm`: the forecasts for the dates as they are. The tab counts the late ones among them. */
export function KanbanTimeline({ desk, calm }: { readonly desk: Desk; readonly calm: ReadonlyMap<string, Forecast> }) {
  const { scale, acts } = desk;
  const { board, today, can, claims, filter, setFilter, saidIn, askedMilestone, openCardRef, openShelfView, showNotice, showQueue } = useKanban();
  const page = useRef<HTMLDivElement>(null);
  const { wide, bar } = useRoom(page);
  const menu = useRef<TimelineMenuHandle>(null);
  const trying = useTrial(acts);
  const { trial, ask } = trying;
  const lead = can.write && can.lead;
  useDeskKeys(desk);

  const query = filter.query.trim();
  const plan = useMemo(() => (board === null ? null : planOf(board, query === '' ? null : finds(board, query, saidIn))), [board, query, saidIn]);
  const moves = trial?.moves;
  /** With the dates that are tried: the red goes away as soon as the day would hold. What has not changed stays the same object, and its row is not drawn anew. */
  const said = useMemo(() => {
    if (board === null || !moves?.length) return calm;
    const tried = forecastsOf(withMoves(board, moves), today);
    return new Map([...tried].map(([id, f]) => [id, ((was) => (was && JSON.stringify(was) === JSON.stringify(f) ? was : f))(calm.get(id))]));
  }, [board, calm, moves, today]);

  const { fold, unfold, shown } = scale;
  const nearest = plan === null || scale.open !== null || query !== '' ? undefined : firstOpen(plan);
  useLayoutEffect(() => {
    if (nearest !== undefined) unfold([nearest]);
  }, [nearest, unfold]);

  // A milestone somebody has asked for in another place: unfolded, in sight, and the keyboard is on it.
  const [wanted, setWanted] = useState<string | null>(null);
  useEffect(() => {
    if (askedMilestone === null || askedMilestone.n === shown.current || plan === null) return;
    shown.current = askedMilestone.n;
    const { id } = askedMilestone;
    // The search may hide it, and so may the row of those that are over.
    const whole = query === '' || board === null ? plan : planOf(board, null);
    if (!plan.all.some((s) => s.m.id === id)) setFilter({ ...filter, query: '' });
    unfold([...(whole.passed.some((s) => s.m.id === id) ? [PASSED] : []), ...(whole.off.some((s) => s.m.id === id) ? [OFF] : []), id]);
    setWanted(id);
  }, [askedMilestone, board, plan, query, shown, filter, setFilter, unfold]);
  useEffect(() => {
    if (wanted === null || wide === 0) return;
    const row = page.current?.querySelector(`[data-timeline-group="${CSS.escape(wanted)}"]`);
    setWanted(null);
    row?.scrollIntoView({ block: 'nearest' });
    row?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [wanted, wide]);

  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = window.setTimeout(() => setCopied(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const [naming, rename] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [fresh, begin] = useState<string | null>(null);
  const [title, setTitle] = useState(readTitle);
  const onTitle = useCallback((next: number, isDone: boolean) => {
    setTitle(next);
    if (isDone) writeTitle(next);
  }, []);
  // A menu hangs on an element, and the pointer is over none: this one is put under it.
  const spot = useRef<HTMLSpanElement>(null);
  const axisOnScreen = useRef<Axis | null>(null);

  const openMenu = useCallback((asked: Asked, anchor: Element) => menu.current?.open(asked, anchor), []);
  const does = useMemo<Does>(() => ({ fold, open: openCardRef, cardMenu: (card, anchor) => openMenu({ kind: 'card', id: card.id }, anchor) }), [fold, openCardRef, openMenu]);
  const held = useCallback((id: string) => claims[id] !== undefined, [claims]);
  if (board === null || plan === null) return null;

  const { change } = acts;
  // The button goes away with the answer, and the milestone into the row of those reached.
  const reach = (m: Milestone) => void change({ do: 'reach', id: m.id }).then(() => keepFocus(milestoneMenuOf(m.id), `[data-timeline-fold="${PASSED}"] button`));
  const make = async (words: string, due: string): Promise<boolean> => {
    const made = await acts.add(words, due);
    if (made !== null) unfold([made]);
    return made !== null;
  };
  const milestoneMenu = (m: Milestone | null, anchor: Element) => openMenu(m === null ? { kind: 'plan' } : { kind: 'milestone', id: m.id }, anchor);
  const newCard = (m: Milestone) => {
    unfold([m.id]);
    setAdding(m.id);
  };
  const asks: Asks = {
    reach,
    menu: milestoneMenu,
    rename,
    renamed: (id, words) => void acts.act(id.startsWith('M-') ? { kind: 'timeline', change: { do: 'edit', id, title: words } } : { kind: 'card', id, patch: { title: words } }),
    help: (m, step) => {
      // To accept is to read and to decide: the page of what waits is the place for it.
      if (step.kind === 'accept') showQueue(true);
      else if (step.kind === 'shift') trying.put(m, step.due);
      else if (step.card !== undefined && step.into !== undefined) void acts.act({ kind: 'card', id: step.card, patch: { milestone: step.into } });
    },
    choose: (m) => ask({ kind: 'cards', id: m.id }),
    newCard: setAdding,
    move: async (card, { over, before }) => {
      const [into, home] = [over === LOOSE ? null : over, milestoneOf(board, card.milestone)?.id ?? null];
      const commands: Command[] = [];
      if (into !== home) {
        // One that lies in the archive is not edited there: the milestone takes it or lets it go.
        if (!('shelf' in card)) commands.push({ kind: 'card', id: card.id, patch: { milestone: into } });
        else commands.push({ kind: 'timeline', change: into !== null ? { do: 'edit', id: into, add: [card.id] } : { do: 'edit', id: home as string, take: [card.id] } });
      }
      if (before !== undefined) commands.push({ kind: 'place', id: card.id, stage: card.stage, before });
      await acts.act(...commands);
    },
    plan: async (card, { from, to }) => void (await change({ do: 'plan', cards: [{ id: card, from, to }] })),
    begin,
    make,
  };
  const copy = (id: string | null) => {
    const m = milestoneOf(board, id);
    const words = m === undefined ? letterOfAll(board, today) : letterOf(board, m, today);
    // A page that was opened by http from another computer has no clipboard at all.
    void (navigator.clipboard?.writeText(words) ?? Promise.reject(new Error('no clipboard'))).then(
      () => setCopied(id ?? ''),
      () => showNotice(t('Not copied. Allow this page to use the clipboard in the browser and try again.', 'Не скопировалось. Разрешите странице доступ к буферу обмена в браузере и повторите.')),
    );
  };

  /** The right button, or its key: what lies under it has a menu of its own. */
  const onContextMenu = (e: MouseEvent) => {
    const at = e.target as Element;
    if (!lead || trial?.by === 'hand' || at.closest('input, textarea, a, [data-timeline-bar], [data-ctb="timeline-legend"]')) return;
    const isKey = e.button !== 2 || (e.clientX === 0 && e.clientY === 0);
    const onScale = at.closest('[data-timeline-scale]');
    const card = at.closest('[data-timeline-card]')?.getAttribute('data-timeline-card');
    const m = milestoneOf(board, at.closest('[data-timeline-group]')?.getAttribute('data-timeline-group'));
    const isNode = at.closest('[data-timeline-node], [data-timeline-take]') !== null;
    const film = onScale?.querySelector('[data-timeline-film]') ?? page.current?.querySelector('[data-timeline-film]');
    // An empty day of the scale is a day, and not the milestone in whose row it lies. One that is over has nothing else to be asked about.
    const isDay = onScale !== null && card === undefined && !isNode && (m === undefined || goesOn(m));
    const axis = axisOnScreen.current;
    let asked: Asked;
    if (card && board.cards.some((c) => c.id === card)) asked = { kind: 'card', id: card };
    else if (isDay && film && axis) asked = { kind: 'day', day: dayAt(axis, e.clientX - film.getBoundingClientRect().left) };
    else if (m && !isDay) asked = { kind: 'milestone', id: m.id };
    else return;
    e.preventDefault();
    if (isKey || spot.current === null) return openMenu(asked, at.closest('button') ?? at);
    spot.current.style.translate = `${e.clientX}px ${e.clientY}px`;
    openMenu(asked, spot.current);
  };

  const isEmpty = (board.timeline?.milestones ?? []).length === 0;
  const common = { board, plan, today, said, open: query === '' ? (scale.open ?? NONE) : EVERYTHING, lead, held, copied, does };
  return (
    <div ref={page} className={styles.page} style={{ '--bar': `${bar}px` } as CSSProperties} data-kanban-timeline="" onContextMenu={onContextMenu}>
      {wide === 0 ? null : isEmpty ? (
        <TimelineEmpty today={today} make={lead ? make : null} bring={() => openShelfView('import')} />
      ) : plan.all.length === 0 && plan.loose.length === 0 ? (
        <CtbEmptyState icon="search" title={t('Nothing found', 'Ничего не найдено')} description={t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')} />
      ) : wide < NARROW ? (
        <TimelinePath {...common} calm={calm} asks={asks} ask={ask} />
      ) : (
        <TimelineTable {...common} isFound={query !== ''} calm={calm} scale={scale} trying={trying} asks={asks} naming={naming} adding={adding} fresh={fresh} title={title} onTitle={onTitle} page={page} axisRef={axisOnScreen} />
      )}
      <span ref={spot} className={styles.spot} aria-hidden="true" />
      <span role="status" className={styles.unseen}>
        {copied === null ? '' : t('Copied', 'Скопировано')}
      </span>
      {trying.bar && trying.dialog === null ? <TimelineBar key={`${trying.bar.own.id} ${trying.bar.mark}`} bar={trying.bar} today={today} /> : null}
      {desk.legend ? <TimelineLegend across={false} onClose={() => desk.showLegend(false)} /> : null}
      <TimelineMenu
        ref={menu}
        today={today}
        moves={moves}
        acts={acts}
        ask={ask}
        put={trying.put}
        copy={copy}
        // In a narrow window there is no room to write in the row, and a window asks.
        rename={(id) => (wide < NARROW && id.startsWith('M-') ? ask({ kind: 'edit', id }) : rename(id))}
        begin={begin}
        newCard={newCard}
        see={(what) => (what === 'today' ? scale.home() : what === 'whole' ? scale.whole() : desk.toggleFull())}
      />
      <TimelineDialogs
        dialog={trying.dialog}
        onClose={(made) => {
          trying.onClose(made);
          // The milestone may have been removed in the window.
          if (made === undefined) keepFocus(milestoneMenuOf(null), OPEN_TAB);
        }}
        onDraft={trying.onDraft}
        onDone={acts.remember}
      />
    </div>
  );
}
