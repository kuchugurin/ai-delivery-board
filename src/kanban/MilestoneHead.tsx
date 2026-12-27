// A milestone as the heading of its cards, on the board and in the list. A long title gives way to the window, its day does not.
import { milestoneOf } from '../domain/board';
import type { Board } from '../domain/board';
import { isOver, milestoneDay, valueTitle } from './view';
import styles from './Kanban.module.css';

/** `value`: as `valueBy` tells it. */
export function MilestoneHead({ board, value }: { readonly board: Board; readonly value: string }) {
  const m = milestoneOf(board, value);
  return (
    <span className={styles.milestoneHead} data-over={isOver('milestone', value, board) ? '' : undefined}>
      <span className={styles.laneName}>{m?.title ?? valueTitle('milestone', value, board)}</span>
      {m === undefined ? null : ` · ${milestoneDay(m)}`}
    </span>
  );
}
