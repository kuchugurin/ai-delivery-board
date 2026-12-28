// A card on its way back from Verify or from accepted work: one line about what has to be redone. The window opens when a card is moved (dragged, from the
// menu, by its stage). The button "Send back" asks in its own place (DecisionBar), and the form of a card in the form itself.
import { useState } from 'react';
import { CtbButton, CtbDialog, CtbTextField } from '../design-system';
import { stageTitle } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import type { Returning } from './KanbanProvider';
import styles from './Kanban.module.css';

function Ask({ card, to }: Pick<Returning, 'card' | 'to'>) {
  const { answerReturn, saving } = useKanban();
  const [why, setWhy] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = () => void answerReturn(why).then((r) => setError(r.ok ? null : r.message));

  return (
    <CtbDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) void answerReturn(null);
      }}
      title={t(`${card.id} goes back to ${stageTitle(to)}`, `${card.id} возвращается в ${stageTitle(to)}`)}
      description={card.title}
      footer={
        <>
          <CtbButton variant="primary" isDisabled={why.trim() === ''} isPending={saving} data-kanban-return="" onPress={send}>
            {t('Send back', 'Вернуть')}
          </CtbButton>
          <CtbButton variant="quiet" onPress={() => void answerReturn(null)}>
            {t('Cancel', 'Отмена')}
          </CtbButton>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (why.trim() !== '' && !saving) send();
        }}
      >
        <CtbTextField
          autoFocus
          label={t('What has to be redone', 'Что переделать')}
          description={t('One line. It stays in the history of the card, and the agent reads it.', 'Одной строкой. Она останется в истории карточки, и агент её прочтёт.')}
          value={why}
          onChange={(v) => {
            setWhy(v);
            setError(null);
          }}
        />
      </form>
      {error === null ? null : (
        <p className={styles.dialogError} role="alert">
          {error}
        </p>
      )}
    </CtbDialog>
  );
}

export function ReturnDialog() {
  const { returning } = useKanban();
  return returning === null || returning.here ? null : <Ask key={returning.card.id} card={returning.card} to={returning.to} />;
}
