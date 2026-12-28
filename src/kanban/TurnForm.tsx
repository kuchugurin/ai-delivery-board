// The business wants something else now: new words for a requirement, or none at all, and always why. It stands where the decision is made: in the line by the
// buttons of a card, or at the bottom of the tab.
import { useState } from 'react';
import { CtbButton, CtbTextField } from '../design-system';
import type { Requirement } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import type { Turning } from './KanbanProvider';
import { useLock, useSettle } from './settle';
import styles from './Kanban.module.css';
import own from './Requirements.module.css';

export function TurnForm({ requirement, turning, onDone }: { readonly requirement: Requirement; readonly turning: Turning; readonly onDone: () => void }) {
  const { turnRequirement, askTurn, saving } = useKanban();
  /** What the person had before their eyes when they began. */
  const [was] = useState(requirement.text);
  const [text, setText] = useState(was);
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const settle = useSettle('[data-kanban-turn-cancel]');
  const { press, lock } = useLock();
  const isChange = turning.do === 'change';
  const ready = why.trim() !== '' && (!isChange || (text.trim() !== '' && text.trim() !== was));
  const close = () => {
    askTurn(null);
    onDone();
  };
  const typed = (put: (v: string) => void) => (v: string) => {
    put(v);
    setError(null);
  };
  return (
    <form
      className={styles.decisionReason}
      {...press}
      data-kanban-turn-form={turning.do}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready || saving) return;
        const about = { was, reason: why, ...(turning.card === null ? {} : { card: turning.card }) };
        void turnRequirement(requirement.id, isChange ? { do: 'change', text: text.trim(), ...about } : { do: 'drop', ...about }).then((r) => {
          if (r.ok) return close();
          lock();
          setError(r.message);
        });
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // it closes the line and not the window around it
        close();
      }}
    >
      <p className={styles.decisionSaid}>
        <strong>{isChange ? t('What the requirement says now', 'Как требование звучит теперь') : t('The requirement is not needed any more', 'Требование больше не нужно')}</strong>
        {isChange ? null : `: ${was}`}
      </p>
      <div className={styles.decisionRow}>
        <div className={own.fields}>
          {isChange ? <CtbTextField autoFocus label={t('New words', 'Новые слова')} labelHidden placeholder={t('New words', 'Новые слова')} value={text} onChange={typed(setText)} /> : null}
          <CtbTextField autoFocus={!isChange} label={t('What has changed, in one line', 'Что изменилось, одной строкой')} labelHidden placeholder={t('What has changed, in one line', 'Что изменилось, одной строкой')} value={why} onChange={typed(setWhy)} />
        </div>
        <div className={styles.decisionButtons} {...settle}>
          <CtbButton variant="primary" size="sm" type="submit" isDisabled={!ready} isPending={saving} data-kanban-turn-send="">
            {isChange ? t('Change', 'Изменить') : t('Drop', 'Снять')}
          </CtbButton>
          <CtbButton variant="secondary" size="sm" onPress={close} data-kanban-turn-cancel="">
            {t('Cancel', 'Отмена')}
          </CtbButton>
        </div>
      </div>
      {error === null ? null : (
        <p className={styles.dialogError} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
