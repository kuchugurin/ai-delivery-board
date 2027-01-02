// The face of a card on the board: the title and one quiet line, the number on the left and the progress on the right. What
// needs a person stands between them as an icon that explains itself in its tooltip: a question, no criteria, sensitive data, a
// pull request, addresses to check. The rest of the facts is in the card window, and on the face only when the view asks for them.

import { memo } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { CtbIcon } from '../design-system';
import { ACCEPTED_STAGES, DATA_CLASSES, SENSITIVE_DATA_CLASSES, TRACKS, hasCriteria, metCount, openQuestions } from '../domain/board';
import type { CommitState, Held, PullRef } from '../api/client';
import { t } from '../i18n';
import type { Card } from '../domain/board';
import { ago, holderName, pullTrouble, pullWords } from './pulls';
import { pagesOf } from './story';
import type { FactId } from './view';
import styles from './Kanban.module.css';

export const trackTitle = (id: Card['track']) => TRACKS.find((x) => x.id === id)?.title ?? id;
/** The sizes from the largest, as a table sorted by them shows them. */
export const trackWords = (): string[] => TRACKS.map((x) => x.title).reverse();
export const dataClassTitle = (id: Card['data_class']) => DATA_CLASSES.find((d) => d.id === id)?.title ?? id;

/** "20.10.2026": the card date as people read it, not as it is stored. */
export const formatDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
};

/** 1 to 7: a colour of the design system. */
export const markStyle = (slot: number): CSSProperties => ({ '--mark': `var(--semantic-color-mark-${slot})` }) as CSSProperties;

export interface KanbanCardProps {
  readonly card: Card;
  /** The folder docs/pdlc/<id>/ already exists in the project. */
  readonly hasDocs: boolean;
  /** The double under the pointer while dragging: the same card, but it does not react to anything. */
  readonly ghost?: boolean;
  /** Open in the panel: the card shows a border. */
  readonly selected?: boolean;
  /** What git knows: an accepted and committed card shows its short hash. */
  readonly commit?: CommitState;
  /** The agent working on it right now. */
  readonly held?: Held;
  /** Its newest pull request. */
  readonly pull?: PullRef;
  readonly markSlot?: number;
  /** What the face says besides the title, the number and the progress. */
  readonly facts: readonly FactId[];
  /** The card stands in a row of its section, so its face does not repeat it. */
  readonly rowSaysSection?: boolean;
  readonly onPointerDown?: (event: ReactPointerEvent<HTMLElement>, card: Card) => void;
  readonly onOpen?: (card: Card) => void;
  /** The menu of the card was asked for: with its button, the right mouse button or the keyboard. */
  readonly onMenu?: (card: Card, anchor: Element) => void;
  /** The list of the addresses to check was asked for. */
  readonly onLinks?: (card: Card, anchor: Element) => void;
}

// Remembered: a card is drawn again when it changes, not on every step of a drag over a board of three hundred.
export const KanbanCard = memo(function KanbanCard({ card, hasDocs, ghost = false, selected = false, commit, held, pull, markSlot, facts, rowSaysSection = false, onPointerDown, onOpen, onMenu, onLinks }: KanbanCardProps) {
  const committed = commit?.kind === 'done' && ACCEPTED_STAGES.includes(card.stage) ? commit : null;
  const done = metCount(card);
  const total = card.criteria.length;
  const failed = card.criteria.filter((c) => c.failed).length;
  // Accepted work has nowhere to go, so there the lock would only frighten.
  const gated = !hasCriteria(card);
  const locked = gated && !ACCEPTED_STAGES.includes(card.stage);
  const sensitive = SENSITIVE_DATA_CLASSES.includes(card.data_class);
  const checks = pagesOf(card);
  const asked = openQuestions(card);
  const says = (fact: FactId) => facts.includes(fact);
  const section = says('section') && !rowSaysSection && card.section !== '' ? card.section : null;
  const more = says('data_class') || (says('ok_owner') && card.ok_owner !== '') || says('date') || (says('work') && (committed !== null || hasDocs));
  const classWords = `${t('Data class', 'Класс данных')}: ${dataClassTitle(card.data_class)}`;
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen?.(card);
    }
  };
  return (
    <div
      className={ghost ? `${styles.card} ${styles.cardGhost}` : styles.card}
      data-kanban-card={ghost ? undefined : card.id}
      data-kanban-card-ghost={ghost ? card.id : undefined}
      data-selected={selected && !ghost ? 'true' : undefined}
      data-mark={markSlot}
      style={markSlot === undefined ? undefined : markStyle(markSlot)}
      role={ghost ? undefined : 'button'}
      tabIndex={ghost ? undefined : 0}
      aria-hidden={ghost ? true : undefined}
      aria-label={ghost ? undefined : t(`${card.id}: ${card.title}. Open the card`, `${card.id}: ${card.title}. Открыть карточку`)}
      onPointerDown={ghost ? undefined : (event) => onPointerDown?.(event, card)}
      onKeyDown={ghost ? undefined : onKeyDown}
      onContextMenu={
        ghost || onMenu === undefined
          ? undefined
          : (event) => {
              event.preventDefault();
              onMenu(card, event.currentTarget);
            }
      }
    >
      {section === null ? null : (
        <span className={styles.cardMark} title={section}>
          {section}
        </span>
      )}
      {ghost || onMenu === undefined ? null : (
        // A plain button: three hundred tooltips are not worth one word that the menu says anyway.
        <button
          type="button"
          className={styles.cardMenu}
          aria-label={t(`Actions with ${card.id}`, `Действия с ${card.id}`)}
          aria-haspopup="menu"
          data-kanban-card-menu={card.id}
          onClick={(event) => onMenu(card, event.currentTarget)}
        >
          <CtbIcon name="more" size="sm" />
        </button>
      )}
      <span className={styles.cardTitle} title={card.section === '' ? card.title : `${card.title}\n${t('Section', 'Раздел')}: ${card.section}`}>
        {card.title}
      </span>
      <span className={styles.cardFoot}>
        <span className={styles.cardNumber}>{card.id}</span>
        {says('track') ? (
          <span className={styles.cardTrack} title={`${t('Task size', 'Размер задачи')}: ${trackTitle(card.track)}`}>
            {trackTitle(card.track)}
          </span>
        ) : null}
        <span className={styles.cardEnd}>
          {asked.length === 0 ? null : (
            <span className={styles.cardWarn} data-kanban-card-question={card.id} title={`${t('Waits for your answer', 'Ждёт вашего ответа')}: ${asked.map((q) => q.text).join('; ')}`}>
              <CtbIcon name="help" size="sm" />
              {asked.length > 1 ? asked.length : null}
            </span>
          )}
          {sensitive && !says('data_class') ? (
            <span className={styles.cardWarn} title={classWords} data-kanban-card-sensitive="">
              <CtbIcon name="shield" size="sm" />
            </span>
          ) : null}
          {pull ? (
            <span
              className={styles.cardPull}
              data-trouble={pullTrouble(pull) ? '' : undefined}
              data-kanban-card-pull={card.id}
              title={`Pull request #${pull.number}: ${pullWords(pull)}`}
            >
              {pullTrouble(pull) ? <CtbIcon name="alert-triangle" size="sm" /> : null}#{pull.number}
            </span>
          ) : null}
          {checks.length === 0 ? null : <Checks card={card} urls={checks} ghost={ghost} onLinks={onLinks} />}
          {locked ? (
            <span className={styles.cardWarn} data-kanban-card-gate={card.id} title={t('No acceptance criteria: the card goes no further without them', 'Нет критериев приёмки: без них карточка дальше не уйдёт')}>
              <CtbIcon name="lock" size="sm" />
            </span>
          ) : gated ? null : (
            <span
              className={styles.cardChecklist}
              data-failed={failed > 0 ? '' : undefined}
              title={t(`Acceptance criteria: ${done} of ${total} checked`, `Критерии приёмки: отмечено ${done} из ${total}`) + (failed > 0 ? t(`, ${failed} not met`, `, не выполнено ${failed}`) : '')}
            >
              {done}/{total}
            </span>
          )}
        </span>
      </span>
      {more ? (
        <span className={styles.cardFoot}>
          {says('data_class') ? (
            <span className={styles.cardClass} data-sensitive={sensitive ? '' : undefined} title={classWords}>
              {sensitive ? <CtbIcon name="shield" size="sm" /> : null}
              <span className={styles.cardOwnerName}>{dataClassTitle(card.data_class)}</span>
            </span>
          ) : null}
          {says('ok_owner') && card.ok_owner !== '' ? (
            <span className={styles.cardOwner} title={t(`Who accepts: ${card.ok_owner}`, `Кто принимает: ${card.ok_owner}`)}>
              <CtbIcon name="user" size="sm" />
              <span className={styles.cardOwnerName}>{card.ok_owner}</span>
            </span>
          ) : null}
          <span className={styles.cardEnd}>
            {says('work') && committed ? (
              <span
                className={styles.cardHash}
                title={`${t('Commit', 'Коммит')} ${committed.short}: ${committed.subject} - ${committed.pushed ? t('on GitHub', 'на GitHub') : t('not pushed', 'не отправлен')}`}
              >
                {committed.short}
              </span>
            ) : null}
            {says('work') && hasDocs ? (
              <span className={styles.cardDocs} title={`${t('Documents', 'Документы')}: ${card.docs}`}>
                <CtbIcon name="folder" size="sm" />
              </span>
            ) : null}
            {says('date') ? <span className={styles.cardDate}>{formatDate(card.date)}</span> : null}
          </span>
        </span>
      ) : null}
      {held ? (
        <span className={styles.cardHeld} data-kanban-card-held={card.id} title={t(`At work: other agents cannot change this card. Taken ${ago(held.since)}, last active ${ago(held.last_write)}`, `В работе: другие агенты эту карточку не изменят. Взята ${ago(held.since)}, последнее действие ${ago(held.last_write)}`)}>
          <CtbIcon name="circle-dot" size="sm" />
          <span className={styles.cardHolder}>
            {holderName(held)} · {ago(held.last_write)}
          </span>
        </span>
      ) : null}
    </div>
  );
});

interface ChecksProps {
  readonly card: Card;
  readonly urls: readonly string[];
  readonly ghost: boolean;
  readonly onLinks?: (card: Card, anchor: Element) => void;
}

/** The addresses to check, behind one icon: a single one opens at once, several open as a list. */
function Checks({ card, urls, ghost, onLinks }: ChecksProps) {
  const icon = <CtbIcon name="external-link" size="sm" />;
  const count = urls.length > 1 ? urls.length : null;
  if (ghost || (count !== null && onLinks === undefined)) {
    return (
      <span className={styles.cardCheck}>
        {icon}
        {count}
      </span>
    );
  }
  if (count !== null) {
    const label = t(`Pages to check: ${count}`, `Что проверить, адресов: ${count}`);
    return (
      <button type="button" className={styles.cardCheck} aria-label={label} title={label} aria-haspopup="menu" data-kanban-card-checks={card.id} onClick={(event) => onLinks?.(card, event.currentTarget)}>
        {icon}
        {count}
      </button>
    );
  }
  return (
    // A press on it neither opens the card nor starts a drag: the event does not reach the card.
    <a
      className={styles.cardCheck}
      href={urls[0]}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${t('Check', 'Проверить')}: ${urls[0]}`}
      title={`${t('Check', 'Проверить')}: ${urls[0]}`}
      data-kanban-card-check={card.id}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {icon}
    </a>
  );
}
