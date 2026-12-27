// What waits for the person, one press away from any tab: the button says how many, its list opens the card or the milestone. Nothing waits: there is no button.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CtbPopover } from '../design-system';
import type { Card, Milestone } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import { changedOf, unmetOf, waitingFor } from './waiting';
import styles from './Kanban.module.css';

export function WaitingPopover() {
  const { board, can, pulls, openCardRef, openTimeline } = useKanban();
  const [open, setOpen] = useState(false);
  if (board === null) return null;
  const { ready, unmet, changed, questions, milestones, total } = waitingFor(board, can, pulls);
  if (total === 0) return null;

  const line = (key: string, card: Card, text: string, note: string, hint: string) => (
    <li key={key}>
      <button
        type="button"
        className={styles.waitingLine}
        title={hint}
        data-kanban-waiting-card={card.id}
        onClick={() => {
          setOpen(false);
          openCardRef(card.id);
        }}
      >
        <span className={styles.waitingId}>{card.id}</span>
        <span className={styles.waitingText}>{text}</span>
        <span className={styles.waitingNote}>{note}</span>
      </button>
    </li>
  );
  const lineOf = (m: Milestone) => (
    <li key={m.id}>
      <button
        type="button"
        className={styles.waitingLine}
        title={m.title}
        data-kanban-waiting-milestone={m.id}
        onClick={() => {
          setOpen(false);
          openTimeline(m.id);
        }}
      >
        <span className={styles.waitingText}>{t(`"${m.title}": all its cards are accepted`, `"${m.title}": все карточки приняты`)}</span>
        <span className={styles.waitingNote}>{t('is that all?', 'это всё?')}</span>
      </button>
    </li>
  );
  const met = (c: Card) => `${c.criteria.filter((x) => x.done).length}/${c.criteria.length}`;
  const group = (title: string, lines: readonly ReactNode[]) =>
    lines.length === 0 ? null : (
      <section aria-label={title}>
        <h3 className={styles.filterLegend}>
          {title} <span className={styles.factNote}>{lines.length}</span>
        </h3>
        <ul className={styles.waitingList}>{lines}</ul>
      </section>
    );

  return (
    <CtbPopover
      placement="bottom end"
      triggerVariant="icon"
      triggerClassName={styles.waiting}
      isOpen={open}
      onOpenChange={setOpen}
      trigger={
        <span data-kanban-waiting={total}>
          {t('Waiting for you', 'Ждут вас')} · {total}
        </span>
      }
    >
      <div className={styles.waitingPopover} data-kanban-waiting-list="">
        {group(t('Can be accepted', 'Можно принять'), ready.map((c) => line(c.id, c, c.title, met(c), c.title)))}
        {group(t('Not all criteria are met', 'Выполнены не все критерии'), unmet.map((c) => line(c.id, c, c.title, met(c), `${c.title}\n${unmetOf(c)[0]?.text ?? ''}`)))}
        {group(t('The code has changed after it was accepted', 'Код изменился после приёмки'), changed.map((c) => line(c.id, c, c.title, changedOf(c, pulls).map((p) => `#${p.number}`).join(', '), c.title)))}
        {group(t('Questions to you', 'Вопросы к вам'), questions.map(({ card, question }) => line(`${card.id}:${question.id}`, card, question.text, '', `${card.title}\n${question.text}`)))}
        {group(t('Milestones', 'Контрольные точки'), milestones.map(lineOf))}
      </div>
    </CtbPopover>
  );
}
