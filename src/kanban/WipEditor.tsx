// The WIP limit of Plan and Build is edited right in the column header. It may be set below the current number of cards:
// the limit does not push out work in progress, it closes the entrance to new cards.
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbPopover, CtbTextField } from '../design-system';
import { LIMITS, stageTitle } from '../domain/board';
import type { WipStage } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

export function WipEditor({ stage, limit }: { readonly stage: WipStage; readonly limit: number }) {
  const { setWip, saving } = useKanban();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(limit));
  const [error, setError] = useState<string | null>(null);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setValue(String(limit));
      setError(null);
    }
  };

  const save = async () => {
    const n = Number(value.trim());
    if (!Number.isInteger(n) || n < LIMITS.wipMin || n > LIMITS.wipMax) {
      setError(t(`A whole number from ${LIMITS.wipMin} to ${LIMITS.wipMax}.`, `Целое число от ${LIMITS.wipMin} до ${LIMITS.wipMax}.`));
      return;
    }
    const r = await setWip(stage, n);
    if (r.ok) setOpen(false);
    else setError(r.message);
  };

  return (
    <CtbPopover
      placement="bottom end"
      triggerVariant="icon"
      triggerLabel={t(`WIP limit of ${stageTitle(stage)}: ${limit}`, `WIP-лимит ${stageTitle(stage)}: ${limit}`)}
      triggerClassName={styles.headIcon}
      trigger={<CtbIcon name="edit" size="sm" />}
      isOpen={open}
      onOpenChange={onOpenChange}
    >
      <form
        className={styles.wipForm}
        data-kanban-wip-form={stage}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <CtbTextField
          label={t(`WIP limit of ${stageTitle(stage)}`, `WIP-лимит ${stageTitle(stage)}`)}
          description={t('How many cards the stage can hold at once.', 'Сколько карточек может стоять в стадии одновременно.')}
          inputMode="numeric"
          numeric
          value={value}
          onChange={setValue}
          isInvalid={error !== null}
          errorMessage={error ?? undefined}
        />
        <CtbButton variant="primary" size="sm" type="submit" isLoading={saving}>
          {t('Save', 'Сохранить')}
        </CtbButton>
      </form>
    </CtbPopover>
  );
}
