// Dates that are tried and not written yet: under the hand, by the keys, or in the window that asks about them. The scale shows them as if they were there. What the person
// lets go of is written at once when nobody counts on the date and nothing could go along with it; otherwise the window asks.
import { useCallback, useState } from 'react';
import { goesOn, milestoneOf } from '../../domain/board';
import type { Milestone } from '../../domain/board';
import { movesAlong } from '../../domain/timeline';
import type { Move } from '../../domain/timeline';
import { useKanban } from '../KanbanProvider';
import type { TimelineDialog } from './TimelineDialogs';

export interface Trial {
  /** The milestone that is moved; `null` when all of them go by a pause. */
  readonly id: string | null;
  /** Every date that would become another one. Empty: it was brought back to its own day. */
  readonly moves: readonly Move[];
  readonly by: 'hand' | 'keys' | 'window' | 'server';
}

export interface Trying {
  readonly trial: Trial | null;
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

export function useTrial(): Trying {
  const { board, changeTimeline, openTimeline, showNotice } = useKanban();
  const [held, setTrial] = useState<Trial | null>(null);
  const [dialog, setDialog] = useState<TimelineDialog | null>(null);
  // Somebody has closed the milestone or removed it meanwhile: there is nothing to try any more, and the scale is free again.
  const trial = held !== null && (held.id === null || (board !== null && goesOn(milestoneOf(board, held.id)))) ? held : null;
  // The same object while it says the same: the scale is drawn once a day of the way, and not on every step of the pointer.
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

  /** A date somebody counts on does not travel with another one: only a tick in the window moves it. */
  const movesOf = (m: Milestone, to: string): Move[] =>
    to === m.due || board === null ? [] : [{ id: m.id, from: m.due, to }, ...movesAlong(board, m, to).filter((x) => !milestoneOf(board, x.id)?.pinned)];
  const tryOn = (m: Milestone, to: string, by: 'hand' | 'keys') => tryAll({ id: m.id, moves: movesOf(m, to), by });
  const put = (m: Milestone, to: string) => {
    const moves = movesOf(m, to);
    if (moves.length === 0 || board === null) return letGo();
    if (m.pinned || movesAlong(board, m, to).length > 0) {
      tryAll({ id: m.id, moves, by: 'window' });
      setDialog({ kind: 'shift', id: m.id, to });
      return;
    }
    tryAll({ id: m.id, moves, by: 'server' });
    void changeTimeline({ do: 'shift', moves }).then((r) => {
      letGo();
      if (!r.ok && r.message) showNotice(r.message);
    });
  };
  return { trial, dialog, ask: setDialog, tryOn, put, letGo, onDraft, onClose };
}
