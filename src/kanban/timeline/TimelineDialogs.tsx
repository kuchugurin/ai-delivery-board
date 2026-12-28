// The windows of the timeline: a new milestone, another date, a pause. Which one is open belongs to whoever shows them.
import { useCallback, useState } from 'react';
import { milestoneOf, pauseOn } from '../../domain/board';
import type { Board } from '../../domain/board';
import type { Move, TimelineChange } from '../../domain/timeline';
import { useKanban } from '../KanbanProvider';
import { momentOn } from '../today';
import { CancelDialog, RemoveDialog } from './CancelDialog';
import { CardsDialog } from './CardsDialog';
import type { Command } from './CommandDialog';
import { LogDialog } from './LogDialog';
import { MilestoneDialog } from './MilestoneDialog';
import { goneWords, isThere, refusalOf } from './dialogs';
import { PauseDialog, ResumeDialog } from './PauseDialog';
import { ShiftDialog } from './ShiftDialog';

export type TimelineDialog =
  | { readonly kind: 'new'; readonly due?: string; readonly cards?: readonly string[] }
  | { readonly kind: 'edit' | 'cards' | 'log' | 'cancel' | 'remove'; readonly id: string }
  /** `to`: the day the human has put it on; without it the window asks. */
  | { readonly kind: 'shift'; readonly id: string; readonly to?: string }
  | { readonly kind: 'pause' | 'resume' | 'cancel_project' };

export interface TimelineDialogsProps {
  readonly dialog: TimelineDialog | null;
  /** `made`: the milestone that was just added. */
  readonly onClose: (made?: string) => void;
  /** The dates chosen in the window now, for the scale behind it; `null` when there are none. */
  readonly onDraft?: (moves: readonly Move[] | null) => void;
  /** It was sent and taken. `was`: the board before it. */
  readonly onDone?: (was: Board, change: TimelineChange, made?: string) => void;
}

export function TimelineDialogs({ dialog, onClose, onDraft, onDone }: TimelineDialogsProps) {
  const { board } = useKanban();
  if (dialog === null || board === null) return null;
  return <Opened key={'id' in dialog ? `${dialog.kind} ${dialog.id}` : dialog.kind} dialog={dialog} shown={board} onClose={onClose} onDraft={onDraft} onDone={onDone} />;
}

/** `shown`: the board on the page when the window opened. */
function Opened({ dialog, shown, onClose, onDraft, onDone }: Omit<TimelineDialogsProps, 'dialog'> & { readonly dialog: TimelineDialog; readonly shown: Board }) {
  const { changeTimeline, saving, today } = useKanban();
  // The page reads the board again and again. A window that followed it would change a date between a look and a press.
  const [board, setBoard] = useState(shown);
  const [now] = useState(() => momentOn(today));
  const [trouble, setTrouble] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const send = (change: TimelineChange) => {
    setTrouble(null);
    // The page may have read a newer board already. The person decides by what they see here.
    void changeTimeline(change, board.version).then(({ ok, message, milestone, fresh }) => {
      if (ok) {
        onDone?.(board, change, change.do === 'add' ? milestone?.id : undefined);
        return onClose(change.do === 'add' ? milestone?.id : undefined);
      }
      if (fresh === undefined) return setTrouble(message);
      // Somebody was first, and the message says so: here is what is there now. Without what the window is about it stays as it was, to say that.
      const isStill = isThere(fresh, dialog, today);
      setTrouble((isStill ? goneWords(board, fresh, change) : refusalOf(fresh, change, now)?.message) ?? message);
      if (isStill) setBoard(fresh);
    });
  };
  const on = useCallback<Command['on']>(
    (put) => (value) => {
      put(value);
      setTrouble(null);
      setTouched(true);
    },
    [],
  );
  const command: Command = { board, now, saving, trouble, touched, on, send, onClose: () => onClose() };

  if (dialog.kind === 'new') return <MilestoneDialog command={command} milestone={null} due={dialog.due} cards={dialog.cards} />;
  if ('id' in dialog) {
    const m = milestoneOf(board, dialog.id);
    if (m === undefined) return null;
    if (dialog.kind === 'shift') return <ShiftDialog command={command} milestone={m} to={dialog.to} onDraft={onDraft} />;
    if (dialog.kind === 'log') return <LogDialog board={shown} milestone={m} today={today} onClose={() => onClose()} />;
    if (dialog.kind === 'cards') return <CardsDialog command={command} milestone={m} />;
    if (dialog.kind === 'edit') return <MilestoneDialog command={command} milestone={m} />;
    if (dialog.kind === 'cancel') return <CancelDialog command={command} milestone={m} />;
    return <RemoveDialog command={command} milestone={m} />;
  }
  if (dialog.kind === 'cancel_project') return <CancelDialog command={command} milestone={null} />;
  if (dialog.kind === 'pause') return <PauseDialog command={command} onDraft={onDraft} />;
  const pause = pauseOn(board, now.slice(0, 10));
  return pause ? <ResumeDialog command={command} pause={pause} onDraft={onDraft} /> : null;
}
