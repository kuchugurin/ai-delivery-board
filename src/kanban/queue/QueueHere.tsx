// "Waiting for you" on the board that is open: one project, and the page lies over the board, which stays as it was under it.
import { useMemo } from 'react';
import { CtbButton } from '../../design-system';
import { lineKey, linesOf, unheardIn } from '../../domain/waiting';
import type { Unheard, WaitingLine } from '../../domain/waiting';
import { t } from '../../i18n';
import { keepFocus } from '../focus';
import { codeStands, whyAlone } from '../../domain/together';
import type { Alone } from '../../domain/together';
import type { Card } from '../../domain/board';
import { useKanban } from '../KanbanProvider';
import { useTabNumber } from '../tabNumber';
import { changedOf, waitingFor } from '../waiting';
import { useApart, useKept } from './kept';
import { groupHere, isUntold } from './lines';
import { Queue } from './Queue';
import styles from '../Kanban.module.css';

/** Which decisions no agent knows of yet. The log comes a moment after the board, and before the first one nothing is known. A server says it with its list. */
function useUnheard(): readonly Unheard[] | null {
  const { tenant, board, can, activity } = useKanban();
  return useMemo(() => (board === null || activity === null || !can.folder ? null : unheardIn(tenant, board, activity.entries)), [activity, board, can, tenant]);
}

/** How much waits, one press away from any tab. Nothing waits, and every agent has been told: there is no button. */
export function WaitingButton() {
  const { tenant, board, can, pulls, showQueue } = useKanban();
  const total = board === null ? null : waitingFor(board, can, pulls).total;
  // On a server the page is in the menu, whatever waits.
  const untold = useKept(tenant, useUnheard()).some(isUntold) && can.folder;
  useTabNumber(can.folder ? total : null);
  return total === null || (total === 0 && !untold) ? null : (
    <CtbButton variant="secondary" size="sm" className={styles.waiting} data-kanban-waiting={total} onPress={() => showQueue(true)}>
      {total === 0 ? t('Tell the agent', 'Напишите агенту') : `${t('Waiting for you', 'Ждут вас')} · ${total}`}
    </CtbButton>
  );
}

/** What waits on this board, line by line. `null`: the board, or the list of a server, has not come yet. */
function useLines(): readonly WaitingLine[] | null {
  const { tenant, board, can, pulls, checked, git, activity, waits } = useKanban();
  return useMemo(() => {
    if (waits !== undefined) return waits.lines?.filter((l) => l.project === tenant) ?? null;
    if (board === null) return null;
    /** Until GitHub has answered nobody can say what the code has changed. */
    const alone = (card: Card): Alone | null | undefined => {
      const [by, commit] = [checked?.[card.id], git?.cards[card.id]];
      return by === undefined || pulls === null ? undefined : whyAlone(board, card, by, codeStands(pulls.cards[card.id] ?? [], commit?.kind === 'ready' ? commit : undefined));
    };
    return linesOf(tenant, board, can, (card) => changedOf(card, pulls).length > 0, activity?.entries ?? [], alone);
  }, [activity, board, can, checked, git, pulls, tenant, waits]);
}

/** In the head of Verify: so many of these cards can be accepted with one press. It accepts nothing: what the agents have decided by themselves is read first, and that stands in the list. */
export function TogetherButton() {
  const { tenant, showQueue, waits } = useKanban();
  const lines = useLines();
  const apart = useApart(waits?.of ?? tenant);
  const group = useMemo(() => groupHere(lines ?? [], apart), [apart, lines]);
  return group === null ? null : (
    <CtbButton variant="secondary" size="sm" className={styles.together} data-kanban-together={group.members?.length} onPress={() => showQueue(true, group)}>
      {`${t('Accept together', 'Принять вместе')} · ${group.members?.length ?? 0}`}
    </CtbButton>
  );
}

export function QueueHere() {
  const { tenant, queueAt, showQueue, openCardRef, openTimeline } = useKanban();
  const lines = useLines();
  const unheard = useUnheard();
  const untold = useKept(tenant, unheard).find(isUntold);
  const back = () => {
    showQueue(false);
    keepFocus(...(queueAt === null ? [] : ['[data-kanban-together]']), '[data-kanban-waiting]', '[data-ctb-tabs-head] [role="tab"][aria-selected="true"]');
  };
  return (
    <div className={styles.over}>
      <Queue
        of={tenant}
        lines={lines}
        unheard={unheard}
        trouble={null}
        start={lines?.length === 0 && untold !== undefined ? lineKey(untold.line) : queueAt}
        around={(_, pane) => pane}
        onOpen={(line) => {
          showQueue(false);
          if (line.waits === 'milestone') openTimeline(line.id);
          else openCardRef(line.id);
        }}
        onBack={back}
      />
    </div>
  );
}
