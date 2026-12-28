// The line at the bottom of the card window, in sight wherever the card is scrolled to: what keeps the work from being accepted, who did it and who checked
// it, and the two answers. The list of stages and dragging do the same. The rules are the same too: a button only asks, the board answers.
// An accepted card gets it again when there is other code in its pull request than the one that was accepted. And code that came while the card was
// open is looked at first.
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { CtbButton } from '../design-system';
import type { Board, Card, StageId } from '../domain/board';
import { t } from '../i18n';
import { whyNot } from './abilities';
import type { Abilities } from './abilities';
import { AskAnother } from './AskAgent';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import type { PullRef, PullsReport } from '../api/client';
import { checkWords } from './story';
import type { Story } from './story';
import { changedOf, returnStage, unmetOf } from './waiting';
import { waitsForAnother, whoDid } from './whoDid';
import styles from './Kanban.module.css';

/** The card waits for the word of this person: its work, or the code that came after they had accepted it. */
export const waitsForDecision = (card: Card, can: Abilities, pulls: PullsReport | null): boolean => can.write && (card.stage === 'verify' || (can.lead && changedOf(card, pulls).length > 0));

/** The first thing that is not met, by its own words. */
function Unmet({ card }: { readonly card: Card }) {
  const [first, ...rest] = unmetOf(card);
  if (first === undefined) return null;
  const what = first.failed ? t('Not met', 'Не выполнен') : first.check_by === 'human' ? t('For you to check', 'Проверьте сами') : t('Not checked', 'Не проверен');
  return (
    <p className={styles.decisionSaid} data-trouble="" data-unmet="" title={first.text}>
      <span>
        <strong>{what}:</strong> {first.text}
      </span>
      {rest.length > 0 ? <span className={styles.factNote}>{t(`and ${rest.length} more`, `и ещё ${rest.length}`)}</span> : null}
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

interface DecisionBarProps {
  readonly card: Card;
  readonly board: Board;
  readonly story: Story | null;
  /** What the board has refused, of anything that was done in this window. */
  readonly refused: string | null;
  readonly onAnswer: (result: OperationResult) => void;
}

export function DecisionBar({ card, board, story, refused, onAnswer }: DecisionBarProps) {
  const { tenant, moveCard, acceptCode, saving, can, pulls, codeNews, lookAtNews } = useKanban();
  const error = refused === null ? null : (
    <p className={styles.dialogError} role="alert" data-kanban-undecided="">
      {refused}
    </p>
  );
  if (!waitsForDecision(card, can, pulls)) return error;
  const changed = can.lead ? changedOf(card, pulls) : [];
  const back = returnStage(card);
  // One look at a time: with two of them the button waits for both, and one press on either is the look.
  const news = can.lead && codeNews.length > 0 ? <Look words={t('New code has come while the card was open', 'Пока карточка была открыта, пришёл новый код')} at={codeNews} onLook={lookAtNews} /> : null;
  const answered = (work: Promise<OperationResult>) =>
    void work.then(onAnswer);
  const move = (to: StageId) => answered(moveCard(card.id, to, null));

  const again = changed.length > 0;
  const notAccepted = again ? null : whyNot(board, card, 'release', can);
  const notReturned = whyNot(board, card, back, can);
  // A criterion that is not met is named by its own words; here only what those words do not explain, such as a full stage.
  const why = [can.lead && unmetOf(card).length === 0 ? notAccepted : null, notReturned].filter((x) => x !== null);
  const ready = notAccepted === null && news === null;
  // A line of its own from the start: the buttons do not jump when the names come from the server.
  const who = story === null ? '\u00a0' : whoDid(card, story.authors, can.folder);
  const another = story !== null && waitsForAnother(card, story.authors);
  const accept: ReactNode = !can.lead ? null : again ? (
    <CtbButton variant="primary" size="sm" isDisabled={saving || !ready} data-kanban-accept-code="" onPress={() => answered(acceptCode(card.id))}>
      {t('Accept the new code', 'Принять новый код')}
    </CtbButton>
  ) : (
    <CtbButton variant={notAccepted === null ? 'primary' : 'secondary'} size="sm" isDisabled={saving || !ready} data-kanban-accept="" onPress={() => move('release')}>
      {t('Accept', 'Принять')}
    </CtbButton>
  );
  return (
    <section className={styles.decision} aria-label={t('Your decision', 'Ваше решение')} data-kanban-decision={again ? 'code' : ''} data-ready={ready ? '' : undefined}>
      <div className={styles.decisionRow}>
        <div className={styles.decisionWords}>
          {again ? (news ?? <Look words={t('The code has changed after it was accepted', 'Код изменился после приёмки')} at={changed} />) : <Unmet card={card} />}
          {again ? null : news}
          {why.map((x) => (
            <p key={x} className={styles.decisionSaid}>
              {x}
            </p>
          ))}
          {who === null && !another ? null : (
            <div className={styles.decisionWho} data-kanban-who="">
              {who === null ? null : <span>{who}</span>}
              {another ? <AskAnother words={checkWords(tenant, card.id)} /> : null}
            </div>
          )}
        </div>
        <div className={styles.decisionButtons}>
          {accept}
          <CtbButton variant="secondary" size="sm" isDisabled={saving || notReturned !== null} data-kanban-send-back="" onPress={() => move(back)}>
            {t('Send back', 'Вернуть')}
          </CtbButton>
        </div>
      </div>
      {error}
    </section>
  );
}
