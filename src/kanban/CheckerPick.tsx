// Who checks the criteria of a card: one choice for all of them, in words. A single criterion is set apart in the form.
import { CtbSelect } from '../design-system';
import { CHECKERS } from '../domain/board';
import type { Card, CheckerId } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';

const ANYONE = 'anyone';
const MIXED = 'mixed';

export function CheckerPick({ card, onAnswer }: { readonly card: Card; readonly onAnswer: (r: OperationResult) => void }) {
  const { updateCard, saving } = useKanban();
  const all = new Set(card.criteria.map((c) => c.check_by ?? ANYONE));
  const chosen = all.size === 1 ? [...all][0] : MIXED;
  const choose = (key: string) => {
    if (key === chosen || key === MIXED) return;
    const check_by = key === ANYONE ? null : (key as CheckerId);
    void updateCard(card.id, { criteria: card.criteria.map((c) => ({ text: c.text, done: c.done, check_by })) }).then(onAnswer);
  };
  return (
    <CtbSelect
      label={t('Who checks', 'Кто проверяет')}
      labelHidden
      variant="toolbar"
      items={[
        { id: ANYONE, label: t('Any agent', 'Любой агент') },
        ...CHECKERS.map((c) => ({ id: c.id, label: c.title, ...(c.id === 'other_agent' ? { hint: t('In Verify you copy a request for its chat', 'В Verify вы скопируете просьбу для его чата') } : {}) })),
        ...(chosen === MIXED ? [{ id: MIXED, label: t('Set one by one', 'По-разному') }] : []),
      ]}
      selectedKey={chosen}
      isDisabled={saving}
      onSelectionChange={(key) => choose(String(key))}
    />
  );
}
