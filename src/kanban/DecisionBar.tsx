// The decision about a card in Verify, at the top of its window: what keeps it from being accepted, and two buttons. The list of stages below it
// and dragging do the same. The rules are the same too: a button only asks, the board answers.
// An accepted card gets it again when there is other code in its pull request than the one that was accepted. And code that came while the card was
// open is looked at first.
import { Fragment } from 'react';
import { CtbButton } from '../design-system';
import { hasCriteria } from '../domain/board';
import type { Board, Card, StageId } from '../domain/board';
import { t } from '../i18n';
import { whyNot } from './abilities';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import type { PullRef } from '../api/client';
import { changedOf, returnStage, unmetOf } from './waiting';
import styles from './Kanban.module.css';

/** On whose word the marks stand, each of them once. `null`: a card from before this was kept. `alone`: whoever is a person here is the reader. */
function checkedBy(card: Card, alone: boolean): string | null {
  if (card.criteria.some((c) => c.checked_by === undefined)) return null;
  const you = t('you', 'вы');
  const names = [...new Set(card.criteria.map((c) => (c.checked_by === null ? (alone ? you : t('a person', 'человек')) : c.checked_by || t('an agent without a name', 'агент без имени'))))];
  const last = names.at(-1) ?? '';
  const all = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : last;
  return t(`Checked by ${all}`, `${names.length === 1 && last !== you ? 'Проверил' : 'Проверили'}: ${names.join(', ')}`);
}

/** What the person has to know before the press: the first thing that is not met, by its own words. */
function Standing({ card, alone }: { readonly card: Card; readonly alone: boolean }) {
  const [first, ...rest] = unmetOf(card);
  if (!hasCriteria(card)) return null;
  if (first === undefined) {
    const all = card.criteria.length;
    return <p className={styles.decisionSaid}>{[t(`${all} of ${all} met`, `Выполнено ${all} из ${all}`), checkedBy(card, alone)].filter(Boolean).join('. ')}</p>;
  }
  const what = first.failed ? t('Not met', 'Не выполнен') : first.check_by === 'human' ? t('For you to check', 'Проверьте сами') : t('Not checked', 'Не проверен');
  return (
    <p className={styles.decisionSaid} data-trouble="">
      <strong>{what}:</strong> {first.text}
      {first.result ? <span className={styles.factNote}> · {first.result}</span> : null}
      {rest.length > 0 ? <span className={styles.factNote}> · {t(`and ${rest.length} more`, `и ещё ${rest.length}`)}</span> : null}
    </p>
  );
}

/** What came after the person had looked, and the way to look: at this very commit. */
function Look({ words, at, onLook }: { readonly words: string; readonly at: readonly PullRef[]; readonly onLook?: () => void }) {
  return (
    <p className={styles.decisionSaid} data-trouble="">
      <strong>{words}:</strong>{' '}
      {at.map((p, i) => (
        <Fragment key={p.number}>
          {i > 0 ? ', ' : null}
          <a href={p.look ?? p.url} target="_blank" rel="noopener noreferrer" onClick={onLook} data-kanban-look={p.number}>
            {t(`look at #${p.number}`, `посмотреть #${p.number}`)}
          </a>
        </Fragment>
      ))}
    </p>
  );
}

export function DecisionBar({ card, board, onAnswer }: { readonly card: Card; readonly board: Board; readonly onAnswer: (result: OperationResult) => void }) {
  const { moveCard, acceptCode, saving, can, pulls, codeNews, lookAtNews } = useKanban();
  const changed = can.write && can.lead ? changedOf(card, pulls) : [];
  if (!can.write || (card.stage !== 'verify' && changed.length === 0)) return null;
  const back = returnStage(card);
  // One look at a time: with two of them the button waits for both, and one press on either is the look.
  const news = can.lead && codeNews.length > 0 ? <Look words={t('New code has come while the card was open', 'Пока карточка была открыта, пришёл новый код')} at={codeNews} onLook={lookAtNews} /> : null;
  const answered = (work: Promise<OperationResult>) =>
    void work.then((r) => {
      onAnswer(r);
      // The buttons go away with the card: without this the keyboard would be left outside the window.
      setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>('[data-ctb="service-panel-body"]')?.focus({ preventScroll: true }));
    });
  const move = (to: StageId) => answered(moveCard(card.id, to, null));
  if (changed.length > 0) {
    return (
      <section className={styles.decision} aria-label={t('Your decision', 'Ваше решение')} data-kanban-decision="code">
        {news ?? <Look words={t('The code has changed after it was accepted', 'Код изменился после приёмки')} at={changed} />}
        <div className={styles.shelfActions}>
          <CtbButton variant="primary" size="sm" isDisabled={saving || news !== null} data-kanban-accept-code="" onPress={() => answered(acceptCode(card.id))}>
            {t('Accept the new code', 'Принять новый код')}
          </CtbButton>
          <CtbButton variant="secondary" size="sm" isDisabled={saving || whyNot(board, card, back, can) !== null} data-kanban-send-back="" onPress={() => move(back)}>
            {t('Send back', 'Вернуть')}
          </CtbButton>
        </div>
      </section>
    );
  }
  const notAccepted = whyNot(board, card, 'release', can);
  const notReturned = whyNot(board, card, back, can);
  // The criteria are said above in their own words; here only what those words do not explain, such as a full stage.
  const why = [can.lead && unmetOf(card).length === 0 ? notAccepted : null, notReturned].filter((x) => x !== null);
  return (
    <section className={styles.decision} aria-label={t('Your decision', 'Ваше решение')} data-kanban-decision="" data-ready={notAccepted === null ? '' : undefined}>
      <Standing card={card} alone={can.folder} />
      {news}
      <div className={styles.shelfActions}>
        {can.lead ? (
          <CtbButton variant={notAccepted === null ? 'primary' : 'secondary'} size="sm" isDisabled={saving || news !== null || notAccepted !== null} data-kanban-accept="" onPress={() => move('release')}>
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
