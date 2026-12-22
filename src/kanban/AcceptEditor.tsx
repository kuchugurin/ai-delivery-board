// How this project accepts work is switched in the header of the Release column, where the answer matters. Only a signed-in
// human can switch it; the server checks that.
import { useState } from 'react';
import { CtbIcon, CtbPopover, CtbRadioGroup } from '../design-system';
import { ACCEPT_MODES } from '../domain/board';
import type { AcceptMode } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

export function AcceptEditor({ mode }: { readonly mode: AcceptMode }) {
  const { setAcceptMode, saving } = useKanban();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hints: Record<AcceptMode, string> = {
    page: t('An agent stops in Verify. You move the card to Release.', 'Агент останавливается в Verify. В Release карточку переводите вы.'),
    word: t(
      'An agent may move the card to Release and must quote what you said. The quote stays on the card. Criteria and documents are still required.',
      'Агент может перевести карточку в Release и обязан процитировать ваши слова. Цитата остаётся на карточке. Критерии и документы нужны по-прежнему.',
    ),
  };

  return (
    <CtbPopover
      placement="bottom end"
      triggerVariant="icon"
      triggerLabel={t('Who moves a card to Release', 'Кто переводит карточку в Release')}
      triggerClassName={styles.headIcon}
      trigger={<CtbIcon name="edit" size="sm" />}
      isOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        setError(null);
      }}
    >
      <div className={styles.acceptForm} data-kanban-accept-form="">
        <CtbRadioGroup
          label={t('Who moves a card to Release', 'Кто переводит карточку в Release')}
          items={ACCEPT_MODES.map((m) => ({ value: m.id, label: m.title, hint: hints[m.id] }))}
          value={mode}
          isDisabled={saving}
          onChange={(value) => void setAcceptMode(value as AcceptMode).then((r) => (r.ok ? setOpen(false) : setError(r.message)))}
        />
        {error === null ? null : (
          <p className={styles.dialogError} role="alert">
            {error}
          </p>
        )}
      </div>
    </CtbPopover>
  );
}
