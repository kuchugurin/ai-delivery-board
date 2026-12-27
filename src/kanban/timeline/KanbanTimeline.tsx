// The timeline: milestones on a scale of days, and under each of them its cards. A milestone and its date are set by hand, everything else draws itself from the moves of the
// cards. In a narrow window the same milestones go from top to bottom (TimelinePath.tsx).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { CtbButton, CtbEmptyState } from '../../design-system';
import { milestoneOf } from '../../domain/board';
import type { Card, Milestone } from '../../domain/board';
import { forecastsOf } from '../../domain/outlook';
import type { Forecast } from '../../domain/outlook';
import type { TimelineChange } from '../../domain/timeline';
import { t } from '../../i18n';
import { CardMenu } from '../CardMenu';
import type { CardMenuHandle } from '../CardMenu';
import { OPEN_TAB, keepFocus, milestoneMenuOf } from '../focus';
import { useKanban } from '../KanbanProvider';
import { finds } from '../view';
import { withMoves } from './dialogs';
import { firstOpen, planOf } from './plan';
import { TimelineDialogs } from './TimelineDialogs';
import { TimelineMenu } from './TimelineMenu';
import type { TimelineMenuHandle } from './TimelineMenu';
import { TimelinePath } from './TimelinePath';
import { EARLIER } from './TimelineRows';
import type { Does } from './TimelineRows';
import { TimelineTable } from './TimelineTable';
import type { TimeScale } from './useTimeScale';
import { useTrial } from './useTrial';
import { letterOf, letterOfAll } from './words';
import styles from './Timeline.module.css';

/** In a narrower window the scale has no room beside the titles. */
const NARROW = 900;
const NONE: ReadonlySet<string> = new Set();
/** While something is searched for, all that was found is unfolded. */
const EVERYTHING = { has: () => true };

/** `calm`: the forecasts for the dates as they are. The tab counts the late ones among them. */
export function KanbanTimeline({ scale, calm }: { readonly scale: TimeScale; readonly calm: ReadonlyMap<string, Forecast> }) {
  const { board, today, can, claims, filter, setFilter, saidIn, askedMilestone, changeTimeline, updateCard, openCardRef, showNotice } = useKanban();
  const page = useRef<HTMLDivElement>(null);
  const { wide, bar } = useRoom(page);
  const menu = useRef<TimelineMenuHandle>(null);
  const cardMenu = useRef<CardMenuHandle>(null);
  const trying = useTrial();
  const { trial, ask } = trying;
  const lead = can.write && can.lead;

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
    // The search may hide it, and so may the row of those reached long ago.
    const whole = query === '' || board === null ? plan : planOf(board, null);
    if (!plan.all.some((s) => s.m.id === id)) setFilter({ ...filter, query: '' });
    unfold(whole.earlier.some((s) => s.m.id === id) ? [EARLIER, id] : [id]);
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

  const does = useMemo<Does>(() => ({ fold, open: openCardRef, cardMenu: (card, anchor) => cardMenu.current?.open(card, anchor) }), [fold, openCardRef]);
  const held = useCallback((id: string) => claims[id] !== undefined, [claims]);
  const openMenu = useCallback((m: Milestone | null, anchor: Element) => menu.current?.open(m?.id ?? null, anchor), []);
  if (board === null || plan === null) return null;

  const report = (r: { readonly ok: boolean; readonly message: string | null }) => (!r.ok && r.message ? showNotice(r.message) : undefined);
  const change = (what: TimelineChange) => changeTimeline(what).then(report);
  // The button goes away with the answer.
  const reach = (m: Milestone) => void change({ do: 'reach', id: m.id }).then(() => keepFocus(milestoneMenuOf(m.id)));
  const move = async (card: Card, milestone: string | null) => {
    // One that lies in the archive is not edited there: the milestone takes it or lets it go.
    if (!('shelf' in card)) report(await updateCard(card.id, { milestone }));
    else if (milestone !== null) await change({ do: 'edit', id: milestone, add: [card.id] });
    else if (card.milestone) await change({ do: 'edit', id: card.milestone, take: [card.id] });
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

  const isEmpty = (board.timeline?.milestones ?? []).length === 0;
  const common = { board, plan, today, said, open: query === '' ? (scale.open ?? NONE) : EVERYTHING, lead, held, copied, does, ask, reach, menu: openMenu };
  return (
    <div ref={page} className={styles.page} style={{ '--bar': `${bar}px` } as CSSProperties} data-kanban-timeline="">
      {wide === 0 ? null : isEmpty ? (
        <CtbEmptyState
          icon="calendar"
          title={t('What will be ready, and when', 'Когда что будет готово')}
          description={t('Set the first milestone: a result and the day it is needed by.', 'Поставьте первую точку: результат и день, к которому он нужен.')}
          action={
            lead ? (
              <CtbButton variant="primary" data-timeline-first="" onPress={() => ask({ kind: 'new' })}>
                {t('Set the first milestone', 'Поставить первую точку')}
              </CtbButton>
            ) : undefined
          }
        />
      ) : plan.all.length === 0 && plan.loose.length === 0 ? (
        <CtbEmptyState icon="search" title={t('Nothing found', 'Ничего не найдено')} description={t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')} />
      ) : wide < NARROW ? (
        <TimelinePath {...common} />
      ) : (
        <TimelineTable {...common} calm={calm} scale={scale} trying={trying} move={move} page={page} />
      )}
      <span role="status" className={styles.unseen}>
        {copied === null ? '' : t('Copied', 'Скопировано')}
      </span>
      <TimelineMenu ref={menu} today={today} ask={ask} change={(what) => void change(what)} copy={copy} />
      <CardMenu ref={cardMenu} />
      <TimelineDialogs
        dialog={trying.dialog}
        onClose={(made) => {
          trying.onClose(made);
          // The milestone may have been removed in the window.
          if (made === undefined) keepFocus(milestoneMenuOf(null), OPEN_TAB);
        }}
        onDraft={trying.onDraft}
      />
    </div>
  );
}

/** The width of the page, and that of its scroll bar: the bar stands in the margin of the page and not beside it. */
function useRoom(page: RefObject<HTMLDivElement>): { readonly wide: number; readonly bar: number } {
  const [room, setRoom] = useState({ wide: 0, bar: 0 });
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const measure = () => setRoom({ wide: el.offsetWidth, bar: el.offsetWidth - el.clientWidth });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [page]);
  return room;
}
