// The line at the bottom of the card window, in sight wherever the card is scrolled to: what keeps the work from being accepted, who did it and who checked
// it, and the two answers. The list of stages and dragging do the same. The rules are the same too: a button only asks, the board answers.
// An accepted card gets it again when there is other code in its pull request than the one that was accepted (ChangedCode). And code that came while the
// card was open is looked at first.
// The reason of a return is typed here too, under the card: what does not hold and what was got stay before the eyes.
import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbTextField } from '../design-system';
import { brokenBy, mustHold } from '../domain/board';
import type { Board, Card } from '../domain/board';
import { t } from '../i18n';
import { whyNot } from './abilities';
import type { Abilities } from './abilities';
import { AskAnother } from './AskAgent';
import { keepFocus } from './focus';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import type { PullRef, PullsReport } from '../api/client';
import { useLock, useSettle } from './settle';
import { backWords, checkWords } from './story';
import type { Story } from './story';
import { nameOf, touchedLine } from './touched';
import type { TouchedHere, TouchedLine } from './touched';
import { TurnForm } from './TurnForm';
import { useTyped } from './typed';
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

/** Sent back once, handed over again, and nobody has looked at this since. It does not keep the work from being accepted: the person knows whether the rework touched it. */
function Old({ card }: { readonly card: Card }) {
  const [first, ...rest] = card.criteria.filter((c) => c.done && c.before_return);
  if (first === undefined) return null;
  return (
    <p className={styles.decisionSaid} data-old="" data-kanban-old="" title={first.text}>
      <span>
        <strong>{t('Checked before the rework', 'Проверено до переделки')}:</strong> {first.text}
      </span>
      {rest.length > 0 ? <span className={styles.factNote}>{t(`and ${rest.length} more`, `и ещё ${rest.length}`)}</span> : null}
    </p>
  );
}

/** What was accepted before in this section: what the work breaks holds it, and what nobody has checked is only told. */
function Before({ board, card, only }: { readonly board: Board; readonly card: Card; readonly only?: 'broken' }) {
  const all = mustHold(board, card);
  return (['broken', 'unchecked'] as const)
    .filter((state) => only === undefined || state === only)
    .map((state) => {
      const [first, ...rest] = all.filter((x) => x.state === state);
      if (first === undefined) return null;
      const { text } = first.requirement;
      return (
        <p key={state} className={styles.decisionSaid} data-unmet="" data-trouble={state === 'broken' ? '' : undefined} data-kanban-before={state} title={text}>
          <span>
            <strong>{state === 'broken' ? t('Broken, though accepted before', 'Сломано прежнее') : t('Accepted before, not checked', 'Прежнее не проверено')}:</strong> {text}
          </span>
          {rest.length > 0 ? <span className={styles.factNote}>{t(`and ${rest.length} more`, `и ещё ${rest.length}`)}</span> : null}
        </p>
      );
    });
}

/** So many names fit into a line and are still read. */
const NAMED = 3;
const hintOf = ({ path, removed }: TouchedHere): string => (removed === 0 ? path : `${path} · ${t(`lines removed or rewritten: ${removed}`, `удалено или переписано строк: ${removed}`)}`);

/** The work has changed earlier tests, or what is checked at all. That may be right, so nothing is held back: the person looks at it. */
function Checks({ line }: { readonly line: TouchedLine }) {
  if (line.count === 0) return <p className={styles.decisionSaid} data-kanban-touched="unknown">{t('It cannot be seen whether the checks were changed', 'Не видно, менялись ли проверки')}</p>;
  const [named, rest] = [line.files.slice(0, NAMED), line.count - Math.min(line.files.length, NAMED)];
  return (
    <p className={styles.decisionSaid} data-old="" data-kanban-touched={line.count}>
      <span>
        <strong>{t('The agent has changed the checks', 'Агент менял проверки')}:</strong>{' '}
        {named.map((f, i) => (
          <Fragment key={f.path}>
            {i > 0 ? ', ' : null}
            {f.look === undefined ? (
              <span title={hintOf(f)}>{nameOf(f.path)}</span>
            ) : (
              <a href={f.look} target="_blank" rel="noopener noreferrer" title={hintOf(f)}>
                {nameOf(f.path)}
              </a>
            )}
          </Fragment>
        ))}
      </span>
      {rest > 0 ? (
        <span className={styles.factNote} title={line.files.slice(NAMED).map(hintOf).join('\n')}>
          {t(`and ${rest} more`, `и ещё ${rest}`)}
        </span>
      ) : null}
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
          <a href={p.changes ?? p.look ?? p.url} target="_blank" rel="noopener noreferrer" onClick={onLook} data-kanban-look={p.number}>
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
  /** Why this card is accepted by itself and not with the others, in a sentence, where the lines here do not say it (queue/lines.ts). */
  readonly alone?: string | null;
  /** What the board has refused, of anything that was done in this window. */
  readonly refused: string | null;
  readonly onAnswer: (result: OperationResult) => void;
  /** It is done. `words`: for the chat of the agent whose work came back; `saved`: when the board wrote that down. */
  readonly onDecided?: (what: 'accepted' | 'returned', words: string | null, saved?: string) => void;
}

/** What has to be redone, in one line: it stays in the history of the card, and the agent reads it. */
function Reason({ card, board, onSent, onGiveUp }: { readonly card: Card; readonly board: Board; readonly onSent: (reason: string, saved?: string) => void; readonly onGiveUp: () => void }) {
  const { tenant, answerReturn, saving } = useKanban();
  // Of this hand-over: thought better of it and pressed again, the words are there.
  const [why, setWhy] = useTyped(`${tenant}/${card.id}/${card.history.at(-1)?.at ?? ''}`);
  const [error, setError] = useState<string | null>(null);
  /** "Cancel" comes in the place of "Send back". */
  const settle = useSettle('[data-kanban-return-cancel]');
  const { press, lock } = useLock();
  const empty = why.trim() === '';
  const giveUp = () => {
    onGiveUp();
    void answerReturn(null);
  };
  return (
    <form
      className={styles.decisionReason}
      {...press}
      data-kanban-reason=""
      onSubmit={(e) => {
        e.preventDefault();
        if (!empty && !saving)
          void answerReturn(why).then((r) => {
            if (!r.ok) {
              lock();
              return setError(r.message);
            }
            setWhy('');
            onSent(why, r.at);
          });
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // it closes the line and not the window around it
        giveUp();
      }}
    >
      <Unmet card={card} />
      <Before board={board} card={card} only="broken" />
      <div className={styles.decisionRow}>
        <CtbTextField
          autoFocus
          label={t('What has to be redone', 'Что переделать')}
          labelHidden
          placeholder={t('What has to be redone, in one line', 'Что переделать, одной строкой')}
          value={why}
          onChange={(v) => {
            setWhy(v);
            setError(null);
          }}
        />
        <div className={styles.decisionButtons} {...settle}>
          <CtbButton variant="primary" size="sm" type="submit" isDisabled={empty} isPending={saving} data-kanban-return="">
            {t('Send back', 'Вернуть')}
          </CtbButton>
          <CtbButton variant="secondary" size="sm" onPress={giveUp} data-kanban-return-cancel="">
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

export function DecisionBar({ card, board, story, alone = null, refused, onAnswer, onDecided }: DecisionBarProps) {
  const { tenant, moveCard, acceptCode, saving, can, git, pulls, codeNews, lookAtNews, returning, turning } = useKanban();
  /** The person has thought better of sending it back: the keyboard goes on from that button, which is drawn anew. */
  const [gaveUp, setGaveUp] = useState(false);
  /** The board has refused and says what is new. The second half of a double press is no answer to that. */
  const { press, lock } = useLock();
  const error = refused === null ? null : (
    <p className={styles.dialogError} role="alert" data-kanban-undecided="">
      {refused}
    </p>
  );
  if (!waitsForDecision(card, can, pulls)) return error;
  if (returning !== null && returning.here && returning.card.id === card.id) return <Reason card={card} board={board} onGiveUp={() => setGaveUp(true)} onSent={(reason, saved) => onDecided?.('returned', backWords(tenant, { id: card.id, stage: returnStage(card) }, reason), saved)} />;
  const turned = turning !== null && turning.card === card.id ? board.requirements?.list.find((r) => r.id === turning.id && r.dropped === undefined) : undefined;
  if (turning !== null && turned !== undefined) {
    return (
      <TurnForm
        key={`${turning.id}:${turning.do}`}
        requirement={turned}
        turning={turning}
        onDone={() => {
          // "Accept" comes in the place of "Change".
          lock();
          keepFocus('[data-kanban-accept]:not([disabled])', '[data-kanban-send-back]');
        }}
      />
    );
  }
  const changed = can.lead ? changedOf(card, pulls) : [];
  const back = returnStage(card);
  // One look at a time: with two of them the button waits for both, and one press on either is the look.
  const fresh = can.lead ? codeNews(card.id) : [];
  const news = fresh.length > 0 ? <Look words={t('New code has come while the card was open', 'Пока карточка была открыта, пришёл новый код')} at={fresh} onLook={() => lookAtNews(card.id)} /> : null;
  const answered = (work: Promise<OperationResult>, pressed: string, accepted = false) =>
    void work.then((r) => {
      onAnswer(r);
      if (r.ok && accepted) onDecided?.('accepted', null);
      if (r.ok) return;
      lock();
      // The buttons take no press while the answer is on its way, and such a one loses the focus.
      keepFocus(`[${pressed}]`);
    });
  const accept_ = () => answered(moveCard(card.id, 'release', null), 'data-kanban-accept', true);
  const sendBack = () => {
    setGaveUp(false);
    answered(moveCard(card.id, back, null, true), 'data-kanban-send-back');
  };

  const again = changed.length > 0;
  const notAccepted = again ? null : whyNot(board, card, 'release', can);
  const notReturned = whyNot(board, card, back, can);
  // A criterion that is not met is named by its own words; here only what those words do not explain, such as a full stage.
  const why = [can.lead && unmetOf(card).length === 0 && (again || brokenBy(board, card).length === 0) ? notAccepted : null, notReturned].filter((x) => x !== null);
  const ready = notAccepted === null && news === null;
  // A line of its own from the start: the buttons do not jump when the names come from the server.
  // Of new code nobody has said yet who checked it.
  const who = again ? null : story === null ? '\u00a0' : whoDid(card, story.authors, can.folder);
  const checks = touchedLine(card, pulls, can.folder ? git?.cards[card.id] : undefined);
  const another = story !== null && waitsForAnother(card, story.authors);
  const accept: ReactNode = !can.lead ? null : again ? (
    <CtbButton variant="primary" size="sm" isDisabled={saving || !ready} data-kanban-accept-code="" onPress={() => answered(acceptCode(card.id), 'data-kanban-accept-code', true)}>
      {t('Accept the new code', 'Принять новый код')}
    </CtbButton>
  ) : (
    <CtbButton variant={notAccepted === null ? 'primary' : 'secondary'} size="sm" isDisabled={saving || !ready} data-kanban-accept="" onPress={accept_}>
      {t('Accept', 'Принять')}
    </CtbButton>
  );
  return (
    <section className={styles.decision} {...press} aria-label={t('Your decision', 'Ваше решение')} data-kanban-decision={again ? 'code' : ''} data-ready={ready ? '' : undefined}>
      <div className={styles.decisionRow}>
        <div className={styles.decisionWords}>
          {again || alone === null ? null : (
            <p className={styles.decisionSaid} data-kanban-alone="">
              <strong>{alone}</strong>
            </p>
          )}
          {again ? null : <Unmet card={card} />}
          {again ? null : <Old card={card} />}
          {again ? null : <Before board={board} card={card} />}
          {checks === null ? null : <Checks line={checks} />}
          {news}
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
          <CtbButton autoFocus={gaveUp} variant="secondary" size="sm" isDisabled={saving || notReturned !== null} data-kanban-send-back="" onPress={sendBack}>
            {t('Send back', 'Вернуть')}
          </CtbButton>
        </div>
      </div>
      {error}
    </section>
  );
}
