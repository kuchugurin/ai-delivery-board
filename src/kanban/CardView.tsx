// A card as it is read, in the order a decision is made: what waits for an answer, how to check the work, the criteria with what was got, what was
// accepted before and has to hold, what was sent back before, the report of the agent with its own decisions first. The facts and the money are below, the description is the last. The order is the same
// in every stage: nobody has to look for anything anew after the card has moved.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbIcon, CtbTextField } from '../design-system';
import { ACCEPTED_STAGES } from '../domain/board';
import type { Board, Card } from '../domain/board';
import { returnsOf } from '../domain/insights';
import { checkPartOf, saysHow } from '../domain/record';
import { backIn } from '../domain/waiting';
import type { BoardMeta, GitView } from '../api/client';
import { t } from '../i18n';
import { CardFacts } from './CardFacts';
import { ChangedCode } from './ChangedCode';
import { CommitBlock } from './CommitBlock';
import { CriteriaBlock } from './CriteriaBlock';
import { waitsForDecision } from './DecisionBar';
import { HandOverBlock } from './HandOverBlock';
import { HowToCheck } from './HowToCheck';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import { QuestionBlock } from './QuestionBlock';
import type { Answered } from './QuestionBlock';
import { MissingText, Points, RecordBlocks } from './RecordView';
import { RequirementsBlock } from './RequirementsBlock';
import { ReturnedBlock } from './ReturnedBlock';
import { Sheet } from './Sheet';
import { deciderOf, unheardOf } from './story';
import type { Story } from './story';
import { changedOf } from './waiting';
import { whoDid } from './whoDid';
import styles from './Kanban.module.css';

/** What the card was sent back for, the newest first. `told`: the last reason already stands in the words for the chat. */
function Returns({ card, story, told }: { readonly card: Card; readonly story: Story | null; readonly told: boolean }) {
  const all = returnsOf(card).slice(told ? 1 : 0);
  if (all.length === 0) return null;
  const explained = all.filter((r) => r.reason !== undefined);
  // While the work goes on, the last reason says what it goes on for.
  const redo = !told && backIn(card) !== null && explained[0] === all[0];
  const line = (r: (typeof all)[number]) => (
    <li key={r.at + r.to}>
      {r.reason} <span className={styles.factNote}>{[deciderOf(story?.list ?? [], r.at), formatDate(r.at.slice(0, 10))].filter(Boolean).join(' · ')}</span>
    </li>
  );
  const before = redo ? explained.slice(1) : explained;
  const silent = all.length - explained.length;
  return (
    <Sheet label={t('Sent back', 'Возвращали')}>
      {redo && explained[0] ? (
        <tr data-prose="" data-kanban-redo="">
          <th scope="row">{t('What to redo', 'Что переделать')}</th>
          <td colSpan={3}>
            <ul className={styles.pullList}>{line(explained[0])}</ul>
          </td>
        </tr>
      ) : null}
      {before.length + silent === 0 ? null : (
        <tr data-prose="" data-kanban-returns="">
          <th scope="row">{redo || told ? t('Sent back before', 'Возвращали раньше') : t('Sent back', 'Возвращали')}</th>
          <td colSpan={3}>
            <ul className={styles.pullList}>
              {before.map(line)}
              {silent > 0 ? (
                <li className={styles.factNote}>
                  {t('without a reason', 'без причины')}: {silent}
                </li>
              ) : null}
            </ul>
          </td>
        </tr>
      )}
    </Sheet>
  );
}

/** The last part of the window. Before the work is handed over it says what has to be done and stands open; later it is there for whoever wants the whole story. */
function Description({ open: usual, children }: { readonly open: boolean; readonly children: ReactNode }) {
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? usual;
  return (
    <section className={styles.viewSection} aria-label={t('Description', 'Описание')} data-kanban-description="">
      <h3 className={styles.foldHead}>
        <button type="button" className={styles.foldButton} aria-expanded={open} onClick={() => setOpen(!open)}>
          <CtbIcon name={open ? 'chevron-down' : 'chevron-right'} size="sm" />
          {t('Description', 'Описание')}
        </button>
      </h3>
      {open ? children : null}
    </section>
  );
}

export interface CardViewProps {
  /** On the page "Waiting for you", and not in its own window over the board. */
  readonly apart?: boolean;
  readonly card: Card;
  readonly board: Board;
  readonly meta: BoardMeta | null;
  readonly git: GitView | null;
  readonly story: Story | null;
  /** The "why not" form is open; the trash icon in the header opens it. */
  readonly trashing: boolean;
  readonly onTrashClose: () => void;
  /** The person has just been told that something here is new: then nothing of it is folded away. */
  readonly news: boolean;
  /** What an action has answered. A refusal is said at the bottom of the window, where it is seen wherever the card is scrolled to. */
  readonly onAnswer: (r: OperationResult) => void;
  /** A question of the agent has been answered, with the words for its chat; `told`: they have been copied. */
  readonly onAnswered?: (what: Answered) => void;
}

export function CardView({ apart = false, card, board, meta, git, story, trashing, onTrashClose, news, onAnswer, onAnswered }: CardViewProps) {
  const { shelveCard, claims, pulls, saving, tenant, can } = useKanban();
  const [reason, setReason] = useState('');
  const accepted = ACCEPTED_STAGES.includes(card.stage);
  const authors = story?.authors ?? [];
  const back = can.write ? unheardOf(board, card, claims[card.id] !== undefined, story) : null;
  const parts = checkPartOf(card.record);
  const { rest } = parts;
  // These two lines were for the time of the work: the criteria, the report and the line by the buttons say it now.
  const spoken = accepted || card.stage === 'verify';
  // While the first agent is still at it, nobody has done or checked anything yet.
  const handedOver = card.history.some((m) => m.to === 'verify');
  // Other code has come since the acceptance: everything that was checked and said is about the former one.
  const changed = changedOf(card, pulls);
  const again = changed.length > 0;
  const did = handedOver ? whoDid(card, authors, can.folder) : null;
  const work = again ? did && `${did} · ${t('the former code', 'прежний код')}` : waitsForDecision(card, can, pulls) ? null : did;
  const lines = spoken ? ([[t('State', 'Состояние'), card.state], [t('Next', 'Что дальше'), card.next]] as const).filter(([, text]) => text !== '') : [];

  return (
    <div className={styles.panel} data-kanban-panel={card.id}>
      <h2 className={styles.viewTitle}>{card.title}</h2>
      {trashing ? (
        <form
          className={styles.trashForm}
          onSubmit={(e) => {
            e.preventDefault();
            void shelveCard(card.id, 'trash', reason).then(onAnswer);
          }}
        >
          <CtbTextField autoFocus label={t('Why it is not being done', 'Почему не делаем')} description={t('One line. It stays with the card in the trash.', 'Одна строка - она останется рядом с карточкой в корзине.')} value={reason} onChange={setReason} />
          <div className={styles.shelfActions}>
            <CtbButton variant="destructive" size="sm" type="submit" isDisabled={reason.trim() === '' || saving}>
              {t('Move to the trash', 'Убрать в корзину')}
            </CtbButton>
            <CtbButton variant="quiet" size="sm" onPress={onTrashClose}>
              {t('Cancel', 'Отмена')}
            </CtbButton>
          </div>
        </form>
      ) : null}
      <QuestionBlock card={card} onAnswer={onAnswer} onAnswered={onAnswered} />
      {back === null ? null : <ReturnedBlock key={back.at} card={card} project={tenant} reason={back.reason} story={story} />}
      {again ? <ChangedCode card={card} changed={changed} story={story} /> : null}
      <HowToCheck card={card} />
      <CriteriaBlock apart={apart} card={card} board={board} authors={authors} former={again} onAnswer={onAnswer} />
      <RequirementsBlock card={card} board={board} authors={authors} former={again} />
      <Returns card={card} story={story} told={back !== null} />
      <HandOverBlock card={card} story={story} former={again} />
      <CardFacts card={card} board={board} meta={meta} story={story} work={work} again={again} onAnswer={onAnswer} />
      {accepted && git && can.folder ? <CommitBlock id={card.id} commit={git.cards[card.id] ?? { kind: 'none', reason: t('git was not read.', 'git не прочитан.') }} /> : null}
      {rest.length > 0 || lines.length > 0 ? (
        <Description open={!spoken || news || (card.stage === 'verify' && !saysHow(parts))}>
          {lines.length === 0 ? null : (
            <Sheet label={t('State and next', 'Состояние и что дальше')}>
              {lines.map(([name, text]) => (
                <tr key={name} data-prose="">
                  <th scope="row">{name}</th>
                  <td colSpan={3}>
                    <Points text={text} />
                  </td>
                </tr>
              ))}
            </Sheet>
          )}
          {rest.length > 0 ? <RecordBlocks blocks={rest} /> : null}
        </Description>
      ) : null}
      {card.record ? null : <MissingText card={card} />}
    </div>
  );
}
