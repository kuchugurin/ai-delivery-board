// Who checks the criteria of a card: one choice for all of them, in words, right under them. A single criterion is set apart in the
// form. For another agent the row gives the words to paste into its chat: the board does not start agents.
import { CtbSelect } from '../design-system';
import { CHECKERS } from '../domain/board';
import type { Card, CheckerId } from '../domain/board';
import { t } from '../i18n';
import { AskAgent } from './AskAgent';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

const ANYONE = 'anyone';
const MIXED = 'mixed';

export function CheckerRow({ card, onAnswer }: { readonly card: Card; readonly onAnswer: (r: { ok: boolean; message: string | null }) => void }) {
  const { tenant, updateCard, saving } = useKanban();
  const all = new Set(card.criteria.map((c) => c.check_by ?? ANYONE));
  const chosen = all.size === 1 ? [...all][0] : MIXED;
  const words = t(
    `Check card ${card.id} on the board, project ${tenant}: go through its criteria and write down what you got.`,
    `Проверь карточку ${card.id} на доске, проект ${tenant}: пройди по критериям и запиши, что получилось.`,
  );
  const choose = (key: string) => {
    if (key === chosen || key === MIXED) return;
    const check_by = key === ANYONE ? null : (key as CheckerId);
    void updateCard(card.id, { criteria: card.criteria.map((c) => ({ text: c.text, done: c.done, check_by })) }).then(onAnswer);
  };
  const asks = card.criteria.some((c) => c.check_by === 'other_agent' && !c.done);
  return (
    <div className={styles.checker} data-kanban-checker="">
      <span>{t('Who checks', 'Кто проверяет')}</span>
      <CtbSelect
        label={t('Who checks', 'Кто проверяет')}
        labelHidden
        variant="toolbar"
        items={[
          { id: ANYONE, label: t('Whoever did the work', 'Кто делал работу') },
          ...CHECKERS.map((c) => ({ id: c.id, label: c.title })),
          ...(chosen === MIXED ? [{ id: MIXED, label: t('Set one by one', 'По-разному') }] : []),
        ]}
        selectedKey={chosen}
        isDisabled={saving}
        onSelectionChange={(key) => choose(String(key))}
      />
      {!asks ? null : card.stage !== 'verify' ? (
        <p className={styles.checkerAsk}>{t('When the card comes to Verify, the words for the other agent appear here.', 'Когда карточка придёт в Verify, здесь появится просьба для другого агента.')}</p>
      ) : (
        <AskAgent lead={t('Paste this into the chat of another agent, such as Codex or Claude Code:', 'Вставьте в чат другого агента, например Codex или Claude Code:')} words={words} />
      )}
    </div>
  );
}
