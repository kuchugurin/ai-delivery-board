// The menu of a milestone, and that of the whole plan. Like the menu of a card it keeps its state to itself: opening it draws no row anew.
import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
import { CtbMenu } from '../../design-system';
import type { CtbMenuItem } from '../../design-system';
import { goesOn, milestoneOf, pauseOn } from '../../domain/board';
import { partsOf, standingOf } from '../../domain/timeline';
import type { TimelineChange } from '../../domain/timeline';
import { t } from '../../i18n';
import { useKanban } from '../KanbanProvider';
import type { TimelineDialog } from './TimelineDialogs';

export interface TimelineMenuHandle {
  /** `null`: the menu of the whole plan. */
  readonly open: (milestone: string | null, anchor: Element) => void;
}
export interface TimelineMenuProps {
  readonly today: string;
  readonly ask: (dialog: TimelineDialog) => void;
  readonly change: (change: TimelineChange) => void;
  readonly copy: (milestone: string | null) => void;
}

export const TimelineMenu = forwardRef<TimelineMenuHandle, TimelineMenuProps>(function TimelineMenu({ today, ask, change, copy }, ref) {
  const { board } = useKanban();
  const [asked, setAsked] = useState<{ readonly id: string | null; readonly anchor: Element } | null>(null);
  useImperativeHandle(ref, () => ({ open: (id, anchor) => setAsked({ id, anchor }) }), []);
  const close = useCallback(() => setAsked(null), []);

  const id = asked?.id ?? null;
  const m = board === null ? undefined : milestoneOf(board, id);
  const parts = board === null || m === undefined ? undefined : partsOf(board).get(m.id);
  const standing = m === undefined ? undefined : standingOf(m, parts);

  const ofPlan = (): CtbMenuItem[] => [
    { id: 'copy', label: t('Copy the plan for a letter', 'Скопировать план для письма'), icon: 'copy' },
    // A cancelled project is brought back first.
    ...(board?.timeline?.cancelled ? [] : board !== null && pauseOn(board, today) ? [{ id: 'resume', label: t('Resume the project…', 'Продолжить проект…'), icon: 'chevron-right', separated: true } as const] : [{ id: 'pause', label: t('Pause the project…', 'Пауза проекта…'), icon: 'pause', separated: true } as const]),
    board?.timeline?.cancelled ? { id: 'restore_project', label: t('Bring the project back', 'Вернуть проект'), icon: 'undo', separated: true } : { id: 'cancel_project', label: t('Cancel the project…', 'Отменить проект…'), icon: 'close' },
  ];
  const ofMilestone = (): CtbMenuItem[] => {
    if (m === undefined) return [];
    const edit = { id: 'edit', label: t('Edit…', 'Править…'), icon: 'edit' } as const;
    const letter = { id: 'copy', label: t('Copy for a letter', 'Скопировать для письма'), icon: 'copy' } as const;
    if (!goesOn(m)) return [{ id: 'reopen', label: t('Reopen', 'Вернуть в работу'), icon: 'undo' }, edit, letter];
    return [
      ...(standing === 'accepted' || standing === 'empty' ? [{ id: 'reach', label: t('Reached', 'Точка пройдена'), icon: 'check' } as const] : []),
      { id: 'shift', label: t('Move…', 'Сдвинуть…'), icon: 'calendar' },
      edit,
      { id: 'pin', label: m.pinned ? t('Unpin the date', 'Открепить дату') : t('Pin the date', 'Закрепить дату'), icon: 'pin' },
      letter,
      { id: 'cancel', label: t('Cancel…', 'Отменить…'), icon: 'close', separated: true },
      ...(parts?.accepted.length ? [] : [{ id: 'remove', label: t('Remove…', 'Удалить…'), icon: 'delete' } as const]),
    ];
  };

  const act = (item: string) => {
    if (item === 'copy') copy(id);
    else if (item === 'pause' || item === 'resume' || item === 'cancel_project') ask({ kind: item });
    else if (item === 'restore_project') change({ do: item });
    else if (m === undefined) return;
    else if (item === 'shift' || item === 'edit' || item === 'cancel' || item === 'remove') ask({ kind: item, id: m.id });
    else if (item === 'reach' || item === 'reopen') change({ do: item, id: m.id });
    else if (item === 'pin') change({ do: 'edit', id: m.id, pinned: !m.pinned });
  };

  const items = asked === null ? [] : asked.id === null ? ofPlan() : ofMilestone();
  return <CtbMenu label={m?.title ?? t('The plan', 'План')} items={items} anchor={items.length > 0 ? (asked?.anchor ?? null) : null} onAction={act} onClose={close} />;
});
