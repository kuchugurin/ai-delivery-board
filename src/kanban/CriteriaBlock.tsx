// Acceptance criteria with what was got on each: the card moves on and is accepted by them. A failed one is crossed where it stands, so that "the second
// criterion" is the same one for the human and for the agent.
import { useState } from 'react';
import { CtbCheckbox, CtbIcon, CtbIconButton } from '../design-system';
import { checkerTitle, hasCriteria, isAccepted, metCount, pinnedAs } from '../domain/board';
import type { Board, Card, Criterion } from '../domain/board';
import { t } from '../i18n';
import { mayChange } from './abilities';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import { checkedApart, checkedBy } from './whoDid';
import styles from './Kanban.module.css';
import own from './Requirements.module.css';

/** What was got on a criterion; by whom, when the marks are of different hands; who is to check an open one, when that differs. Nothing to say means no line. */
function Note({ criterion: c, who, checker, old, pinned }: { readonly pinned: boolean; readonly criterion: Criterion; readonly who: string | null; readonly checker: boolean; readonly old: boolean }) {
  const parts = [
    c.result ?? (c.failed ? t('does not hold', 'не выполнен') : null),
    who,
    checker && !c.done && !c.failed && c.check_by !== undefined ? t(`to be checked by: ${checkerTitle(c.check_by).toLowerCase()}`, `проверяет: ${checkerTitle(c.check_by).toLowerCase()}`) : null,
    old && c.before_return ? t('before the rework', 'до переделки') : null,
    pinned ? t('pinned', 'закреплено') : null,
  ].filter((x) => x !== null);
  return parts.length === 0 ? null : (
    <p className={styles.criterionNote} data-kanban-criterion-note="">
      {c.test === undefined || c.result === undefined ? (
        parts.join(' · ')
      ) : (
        <>
          {c.result} · <strong className={own.test}>{t(`test ${c.test}`, `тест ${c.test}`)}</strong>
          {parts.slice(1).map((x) => ` · ${x}`)}
        </>
      )}
    </p>
  );
}

/** What has to hold in later work too. Of accepted work it is a requirement already: it is changed on its own tab, with a reason. */
function PinButton({ card, criterion, held, onPin, onOpen }: { readonly card: Card; readonly criterion: Criterion; readonly held: boolean; readonly onPin: () => void; readonly onOpen: (() => void) | null }) {
  const { saving } = useKanban();
  const on = held || criterion.pin === true;
  const where = card.section === '' ? t('in every new task without a section', 'в каждой новой задаче без раздела') : t(`in every new task of the section "${card.section}"`, `в каждой новой задаче раздела "${card.section}"`);
  const label = held ? t('Pinned. It is changed or dropped on the tab "Requirements"', 'Закреплено. Изменить или снять - на вкладке "Требования"') : on ? t('Unpin', 'Открепить') : t(`Pin: check it ${where}`, `Закрепить: проверять ${where}`);
  return <CtbIconButton icon="pin" label={label} className={own.pin} aria-pressed={on} isDisabled={saving || (held && onOpen === null)} onPress={held ? (onOpen ?? undefined) : onPin} data-kanban-pin={on ? 'on' : ''} />;
}

interface CriteriaBlockProps {
  readonly card: Card;
  readonly board: Board;
  readonly authors: readonly string[];
  /** There is other code now than the one that was checked: the marks are history, folded away. */
  readonly former: boolean;
  /** On the page "Waiting for you": the tabs of the board are not at hand there. */
  readonly apart: boolean;
  readonly onAnswer: (r: OperationResult) => void;
}

export function CriteriaBlock({ card, board, authors, former, apart: alone, onAnswer }: CriteriaBlockProps) {
  const { updateCard, saving, can, setTab, openDialog } = useKanban();
  const [unfolded, setUnfolded] = useState(false);
  const mine = mayChange(can, card);
  // Asked when the work is accepted, and later on accepted work: before that nobody knows whether it was right.
  const pins = can.write && can.lead && (card.stage === 'verify' || isAccepted(card.stage));
  // Sent back, and nobody has looked since: the heading says it once for all of them, and otherwise each old mark says it for itself.
  const allOld = card.criteria.some((c) => c.before_return) && card.criteria.every((c) => c.before_return || !(c.done || c.failed));
  const done = allOld ? card.criteria.filter((c) => c.done).length : metCount(card);
  const heading = former ? t('Checked before the new code', 'Проверено до нового кода') : allOld ? t('Checked before the rework', 'Проверено до переделки') : t('Acceptance criteria', 'Критерии приёмки');
  const apart = checkedApart(card);
  const checkers = card.criteria.some((x) => x.check_by !== card.criteria[0]?.check_by);
  const count = t(`${done} of ${card.criteria.length}`, `${done} из ${card.criteria.length}`);
  if (former && !unfolded) {
    return (
      <section className={`${styles.criteriaBlock} ${styles.formerBlock}`} aria-label={t('Acceptance criteria', 'Критерии приёмки')} data-kanban-criteria="former">
        <h3 className={styles.foldHead}>
          <button type="button" className={`${styles.foldButton} ${styles.formerButton}`} aria-expanded={false} onClick={() => setUnfolded(true)}>
            <CtbIcon name="chevron-right" size="sm" />
            <span>{t('Checked before the new code', 'Проверено до нового кода')}</span>
            <span className={styles.criteriaCount}>{count}</span>
          </button>
        </h3>
      </section>
    );
  }
  return (
    <section className={styles.criteriaBlock} aria-label={t('Acceptance criteria', 'Критерии приёмки')} data-complete={hasCriteria(card) && !allOld && done === card.criteria.length ? '' : undefined} data-broken={card.criteria.some((c) => c.failed && !c.done) ? '' : undefined} data-kanban-criteria="">
      <h3 className={styles.criteriaHead}>
        <span className={styles.recordHeadMain}>{heading}</span>
        {hasCriteria(card) ? <span className={styles.criteriaCount}>{count}</span> : null}
      </h3>
      {hasCriteria(card) ? (
        <div className={styles.criteriaList}>
          {card.criteria.map((c, i) => {
            const held = pinnedAs(board, card, c) !== undefined;
            const line = (
              <>
                <CtbCheckbox
                  isSelected={c.done}
                  isCrossed={c.failed === true}
                  isDisabled={!mine}
                  isReadOnly={saving}
                  // Only the marks are sent: the old result does not stay under a new mark.
                  onChange={(next) => void updateCard(card.id, { criteria: card.criteria.map((x, j) => ({ text: x.text, done: j === i ? next : x.done })) }).then(onAnswer)}
                >
                  <span>
                    {c.failed ? <span className={styles.srOnly}>{t('does not hold: ', 'не выполнен: ')}</span> : null}
                    {c.text}
                  </span>
                </CtbCheckbox>
                <Note criterion={c} who={apart ? checkedBy(c, authors, can.folder) : null} checker={checkers} old={!allOld} pinned={held || c.pin === true} />
              </>
            );
            return (
              <div key={i} className={pins ? `${styles.criterionView} ${own.pinned}` : styles.criterionView} data-failed={c.failed ? '' : undefined}>
                {pins ? (
                  <>
                    <div>{line}</div>
                    <PinButton
                      card={card}
                      criterion={c}
                      held={held}
                      onPin={() => void updateCard(card.id, { criteria: card.criteria.map((x, j) => ({ text: x.text, done: x.done, ...(j === i ? { pin: x.pin !== true } : {}) })) }).then(onAnswer)}
                      onOpen={alone ? null : () => void (openDialog(null) && setTab('requirements'))}
                    />
                  </>
                ) : (
                  line
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className={styles.gateNote}>{t('No criteria, so the card will not leave Inbox. Add them with the pencil above.', 'Критериев нет - карточка не уйдёт дальше Inbox. Добавить - карандашом вверху окна.')}</p>
      )}
    </section>
  );
}
