// Dates that are tried and not written yet: under the hand, by the keys, in the window that asks about them, in the bar at the bottom. The scale shows them as if they were there.
//
// WHAT IS LET GO OF is written at once, with all that stands after it and that nobody counts on: a plan is moved many times before it is right. The bar at the bottom says what has moved,
// and there a date can be left where it was, the cause named, all of it taken back. A date somebody counts on is not written until the cause is told: until then it is only tried.
import { useCallback, useMemo, useState } from 'react';
import { goesOn, milestoneOf } from '../../domain/board';
import type { Milestone } from '../../domain/board';
import type { Move, TimelineChange } from '../../domain/timeline';
import { useKanban } from '../KanbanProvider';
import { momentOn } from '../today';
import { NO_PICKS, asksCause, explainOf, isTicked, picked, refusalOf, rowsOfShift, shiftOf, tickedOf, wordsOf } from './dialogs';
import type { Picks, Row, Why } from './dialogs';
import type { TimelineDialog } from './TimelineDialogs';
import type { Acts } from './useActs';
import { movesWith } from './verdict';

export interface Trial {
  /** The milestone that is moved; `null` when all of them go by a pause. */
  readonly id: string | null;
  /** Every date that would become another one. Empty: it was brought back to its own day. */
  readonly moves: readonly Move[];
  readonly by: 'hand' | 'keys' | 'window' | 'server' | 'bar';
}

/** What the bar at the bottom speaks of. */
interface Moved {
  readonly own: Move;
  /** What could go along, as it stood before the move. */
  readonly rows: readonly Row[];
  readonly picks: Picks;
  /** The date is on the board already; otherwise it waits for its cause. */
  readonly isWritten: boolean;
  readonly why: Why;
  /** Where the past stood before it. */
  readonly mark: number;
}
export interface Bar extends Moved {
  readonly title: string;
  /** The cause has to be told before this is written. */
  readonly asks: boolean;
  /** Nothing is missing. */
  readonly isReady: boolean;
  readonly says: string | null;
  readonly pick: (row: Row, on: boolean) => void;
  readonly say: (why: Why) => void;
  readonly giveBack: () => void;
  readonly finish: () => void;
}

export interface Trying {
  readonly trial: Trial | null;
  readonly bar: Bar | null;
  readonly dialog: TimelineDialog | null;
  readonly ask: (dialog: TimelineDialog) => void;
  readonly tryOn: (m: Milestone, to: string, by: 'hand' | 'keys') => void;
  readonly put: (m: Milestone, to: string) => void;
  readonly letGo: () => void;
  /** For the windows (TimelineDialogsProps). */
  readonly onDraft: (moves: readonly Move[] | null) => void;
  readonly onClose: (made?: string) => void;
}

const same = (a: readonly Move[], b: readonly Move[]): boolean => a.length === b.length && a.every((x, i) => x.id === b[i]?.id && x.to === b[i]?.to);

export function useTrial(acts: Acts): Trying {
  const { board, today, openTimeline } = useKanban();
  const [held, setTrial] = useState<Trial | null>(null);
  const [dialog, setDialog] = useState<TimelineDialog | null>(null);
  const [moved, setMoved] = useState<Moved | null>(null);
  // Somebody has closed the milestone or removed it meanwhile: there is nothing to try any more, and the scale is free again.
  const isThere = (id: string) => board !== null && goesOn(milestoneOf(board, id));
  const tried = held !== null && (held.id === null || isThere(held.id)) ? held : null;
  /** The same object while it says the same: the scale is drawn once a day of the way, and not on every step of the pointer. */
  const tryAll = useCallback((next: Trial) => setTrial((was) => (was !== null && was.id === next.id && was.by === next.by && same(was.moves, next.moves) ? was : next)), []);
  const letGo = useCallback(() => setTrial(null), []);
  const onDraft = useCallback((moves: readonly Move[] | null) => (moves === null ? setTrial(null) : tryAll({ id: dialog?.kind === 'shift' ? dialog.id : null, moves, by: 'window' })), [dialog, tryAll]);
  const onClose = useCallback(
    (made?: string) => {
      setDialog(null);
      setTrial(null);
      if (made !== undefined) openTimeline(made);
    },
    [openTimeline],
  );

  // ---- the bar
  /** What it still has to write: all of it, or only the dates somebody counts on that were ticked after the rest was written. */
  const pendingOf = ({ own, rows, picks, isWritten }: Moved): Move[] => (isWritten ? tickedOf(rows.filter((r) => r.pinned), picks) : [own, ...tickedOf(rows, picks)]);
  // Taken back by Ctrl and Z, or moved on from another place: what the bar says is not so any more.
  const holds = (it: Moved): boolean => board !== null && isThere(it.own.id) && (!it.isWritten || milestoneOf(board, it.own.id)?.due === it.own.to);
  const known = moved !== null && holds(moved) ? moved : null;
  const pending = useMemo(() => (known === null ? [] : pendingOf(known)), [known]);
  const waits = useMemo<Trial | null>(() => (known === null || pending.length === 0 ? null : { id: known.own.id, moves: pending, by: 'bar' }), [known, pending]);
  /** What the bar would send, and what the rules say to it now. */
  const sendingOf = (it: Moved): { readonly changes: TimelineChange[]; readonly refusal: ReturnType<typeof refusalOf>; readonly asks: boolean } => {
    const now = momentOn(today);
    const left = pendingOf(it);
    if (board === null) return { changes: [], refusal: null, asks: false };
    const explain = it.isWritten && it.why.cause !== null ? [explainOf(it.own.id, it.why)] : [];
    const changes = [...explain, ...(left.length > 0 ? [shiftOf(left, it.why)] : [])];
    return { changes, refusal: changes.map((c) => refusalOf(board, c, now)).find((r) => r !== null) ?? null, asks: left.length > 0 && asksCause(board, left, now) };
  };
  const finish = async (it: Moved) => {
    const { changes, refusal } = sendingOf(it);
    if (refusal !== null) return;
    // Until the answer the dates stay where they are tried.
    const isDone = changes.length === 0 || (await acts.act(...changes.map((change) => ({ kind: 'timeline', change }) as const)));
    if (isDone) setMoved((was) => (was?.own === it.own ? null : was));
  };
  const pick = (it: Moved, row: Row, on: boolean) => {
    setMoved({ ...it, picks: picked(it.picks, [row], on) });
    // One that nobody counts on goes and comes back at once, like the first one.
    if (it.isWritten && !row.pinned) void acts.change({ do: 'shift', moves: [on ? { id: row.id, from: row.from, to: row.to } : { id: row.id, from: row.to, to: row.from }] }).then((ok) => (ok ? undefined : setMoved(it)));
  };
  const giveBack = (it: Moved) => {
    setMoved(null);
    if (it.isWritten) void acts.backTo(it.mark);
  };
  const bar = ((): Bar | null => {
    if (known === null || board === null || tried !== null) return null;
    const { refusal, asks } = sendingOf(known);
    return {
      ...known,
      title: milestoneOf(board, known.own.id)?.title ?? '',
      asks,
      isReady: refusal === null,
      says: wordsOf(refusal),
      pick: (row, on) => pick(known, row, on),
      say: (why) => setMoved({ ...known, why }),
      giveBack: () => giveBack(known),
      finish: () => void finish(known),
    };
  })();

  // ---- by hand and by the keys
  const movesOf = (m: Milestone, to: string): Move[] => (to === m.due || board === null ? [] : movesWith(board, m, to));
  const tryOn = (m: Milestone, to: string, by: 'hand' | 'keys') => tryAll({ id: m.id, moves: movesOf(m, to), by });
  const put = (m: Milestone, to: string) => {
    if (to === m.due || board === null) {
      if (known !== null && !known.isWritten && known.own.id === m.id) setMoved(null);
      return letGo();
    }
    const [own, rows] = [{ id: m.id, from: m.due, to }, rowsOfShift(board, m, to, momentOn(today))];
    const again = known !== null && !known.isWritten && known.own.id === m.id ? known : null;
    const next: Moved = { own, rows, picks: again?.picks ?? NO_PICKS, isWritten: !m.pinned, why: again?.why ?? { cause: null, reason: '', day: today }, mark: acts.mark() };
    // A cause that was chosen and not sent yet belongs to the move before this one.
    if (known !== null && again === null) void finish(known);
    if (m.pinned) {
      letGo();
      return setMoved(next);
    }
    tryAll({ id: m.id, moves: [own, ...rows.filter((r) => isTicked(r, NO_PICKS))], by: 'server' });
    void acts.change({ do: 'shift', moves: [own, ...tickedOf(rows, NO_PICKS)] }).then((ok) => {
      letGo();
      setMoved(ok ? next : null);
    });
  };
  return { trial: tried ?? waits, bar, dialog, ask: setDialog, tryOn, put, letGo, onDraft, onClose };
}
