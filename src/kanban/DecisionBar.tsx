// The decision about a card in Verify, at the top of its window: what keeps it from being accepted, and two buttons. The list of stages below it
// and dragging do the same. The rules are the same too: a button only asks, the board answers.
import { CtbButton } from '../design-system';
import { hasCriteria } from '../domain/board';
import type { Board, Card, StageId } from '../domain/board';
import { t } from '../i18n';
import { whyNot } from './abilities';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import { returnStage, unmetOf } from './waiting';
import styles from './Kanban.module.css';

/** What the person has to know before the press: the first thing that is not met, by its own words. */
function Standing({ card }: { readonly card: Card }) {
  const [first, ...rest] = unmetOf(card);
  if (!hasCriteria(card)) return null;
  if (first === undefined) return <p className={styles.decisionSaid}>{t(`All the criteria are met: ${card.criteria.length} of ${card.criteria.length}`, `Все критерии выполнены: ${card.criteria.length} из ${card.criteria.length}`)}</p>;
  const what = first.failed ? t('Not met', 'Не выполнен') : first.check_by === 'human' ? t('Checked by you', 'Проверяете вы') : t('Not checked', 'Не проверен');
  return (
    <p className={styles.decisionSaid} data-trouble="">
      <strong>{what}:</strong> {first.text}
      {first.result ? <span className={styles.factNote}> · {first.result}</span> : null}
      {rest.length > 0 ? <span className={styles.factNote}> · {t(`and ${rest.length} more`, `и ещё ${rest.length}`)}</span> : null}
    </p>
  );
}

export function DecisionBar({ card, board, onAnswer }: { readonly card: Card; readonly board: Board; readonly onAnswer: (result: OperationResult) => void }) {
  const { moveCard, saving, can } = useKanban();
  if (card.stage !== 'verify' || !can.write) return null;
  const back = returnStage(card);
  const move = (to: StageId) =>
    void moveCard(card.id, to, null).then((r) => {
      onAnswer(r);
      // The buttons go away with the card: without this the keyboard would be left outside the window.
      setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>('[data-ctb="service-panel-body"]')?.focus({ preventScroll: true }));
    });
  const notAccepted = whyNot(board, card, 'release', can);
  const notReturned = whyNot(board, card, back, can);
  // The criteria are said above in their own words; here only what those words do not explain, such as a full stage.
  const why = [can.lead && unmetOf(card).length === 0 ? notAccepted : null, notReturned].filter((x) => x !== null);
  return (
    <section className={styles.decision} aria-label={t('Your decision', 'Ваше решение')} data-kanban-decision="" data-ready={notAccepted === null ? '' : undefined}>
      <Standing card={card} />
      <div className={styles.shelfActions}>
        {can.lead ? (
          <CtbButton variant={notAccepted === null ? 'primary' : 'secondary'} size="sm" isDisabled={saving || notAccepted !== null} data-kanban-accept="" onPress={() => move('release')}>
            {t('Accept', 'Принять')}
          </CtbButton>
        ) : null}
        <CtbButton variant="secondary" size="sm" isDisabled={saving || notReturned !== null} data-kanban-send-back="" onPress={() => move(back)}>
          {t('Send back', 'Вернуть')}
        </CtbButton>
      </div>
      {why.map((x) => (
        <p key={x} className={styles.decisionWhy}>
          {x}
        </p>
      ))}
    </section>
  );
}
