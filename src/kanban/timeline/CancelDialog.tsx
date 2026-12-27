// What will not be done: a milestone or the whole project, with a reason that agents read too. And a milestone that was a slip: it goes without a trace.
import { useState } from 'react';
import { CtbTextField } from '../../design-system';
import type { Milestone } from '../../domain/board';
import type { TimelineChange } from '../../domain/timeline';
import { t } from '../../i18n';
import { CommandDialog } from './CommandDialog';
import type { Command } from './CommandDialog';
import { cardsIn, refusalOf, wordsOf } from './dialogs';
import styles from './dialogs.module.css';

/** `milestone`: `null` for the whole project. */
export function CancelDialog({ command, milestone: m }: { readonly command: Command; readonly milestone: Milestone | null }) {
  const [reason, setReason] = useState('');
  const change: TimelineChange = m === null ? { do: 'cancel_project', reason } : { do: 'cancel', id: m.id, reason };
  const refusal = refusalOf(command.board, change, command.now);
  return (
    <CommandDialog
      command={command}
      name={change.do}
      title={m === null ? t('Cancel the project', 'Отменить проект') : t(`Cancel "${m.title}"`, `Отменить "${m.title}"`)}
      button={m === null ? t('Cancel the project', 'Отменить проект') : t('Cancel the milestone', 'Отменить точку')}
      leave={t('Close', 'Закрыть')}
      isReady={refusal === null}
      says={wordsOf(refusal)}
      first="field"
      onSend={() => command.send(change)}
    >
      <CtbTextField label={t('Why', 'Почему')} value={reason} onChange={command.on(setReason)} />
      <p className={styles.note}>
        {m === null
          ? t('Agents start nothing new. Nothing on the board is deleted, and the project can be brought back.', 'Агенты не начнут ничего нового. На доске ничего не удаляется, проект можно вернуть.')
          : t('Its cards stay on the board and agents do not start them. It can be reopened.', 'Карточки останутся на доске, агенты их не начнут. Точку можно вернуть.')}
      </p>
    </CommandDialog>
  );
}

export function RemoveDialog({ command, milestone: m }: { readonly command: Command; readonly milestone: Milestone }) {
  return (
    <CommandDialog
      command={command}
      name="remove"
      title={t(`Remove "${m.title}"?`, `Удалить "${m.title}"?`)}
      button={t('Remove', 'Удалить')}
      isReady
      isFinal
      first="leave"
      onSend={() => command.send({ do: 'remove', id: m.id })}
    >
      {cardsIn(command.board, m.id).size > 0 ? <p className={styles.text}>{t('Its cards stay on the board.', 'Карточки останутся на доске.')}</p> : null}
    </CommandDialog>
  );
}
