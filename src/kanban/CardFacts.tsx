// The facts of a card in one table under what a decision is made by: where the work is and what comes next, then the short facts in pairs, then its links.
// A row stands here only when there is something in it. What the work cost by agents and kinds of tokens unfolds under the table.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbIcon, CtbSelect } from '../design-system';
import { ACCEPTED_STAGES, SENSITIVE_DATA_CLASSES, STAGES, acceptedAt, acceptedOnWord, decisionsOf, hasCriteria, milestoneOf } from '../domain/board';
import type { Board, Card, StageId } from '../domain/board';
import type { BoardMeta } from '../api/client';
import { t } from '../i18n';
import { mayChange, whyNot } from './abilities';
import { inStage } from './age';
import { CheckerPick } from './CheckerPick';
import { costsInShort } from './costsInShort';
import { EconomicsBlock } from './EconomicsBlock';
import { dataClassTitle, formatDate, trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import type { OperationResult } from './KanbanProvider';
import { ago, holderName, pullTrouble, pullWords } from './pulls';
import { Decisions, FormerCriteria } from './QuestionBlock';
import { Inline, Points } from './RecordView';
import { deciderOf, isOutdated } from './story';
import type { Story } from './story';
import { milestoneDay } from './view';
import styles from './Kanban.module.css';

interface Fact {
  readonly name: string;
  readonly value: ReactNode;
  readonly tone?: 'warning';
}

const none = <span className={styles.factNote}>-</span>;

/** Short facts, two in a row. One that is not there leaves no hole: the next takes its place. */
function Pairs({ facts }: { readonly facts: readonly (Fact | null)[] }) {
  const all = facts.filter((f) => f !== null);
  const rows = Array.from({ length: Math.ceil(all.length / 2) }, (_, i) => all.slice(2 * i, 2 * i + 2));
  return rows.map((row) => (
    <tr key={row[0]?.name} data-pair="">
      {row.map((f) => [
        <th key={f.name} scope="row">
          {f.name}
        </th>,
        <td key={`${f.name}:`} colSpan={row.length === 1 ? 3 : undefined} data-tone={f.tone}>
          {f.value}
        </td>,
      ])}
    </tr>
  ));
}

/** A fact that needs the whole width. */
function Wide({ name, prose, mark, children }: { readonly name: string; readonly prose?: boolean; readonly mark?: string; readonly children: ReactNode }) {
  return (
    <tr data-prose={prose ? '' : undefined} {...(mark ? { [`data-kanban-${mark}`]: '' } : {})}>
      <th scope="row">{name}</th>
      <td colSpan={3}>{children}</td>
    </tr>
  );
}

export const Sheet = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <table className={`${styles.grid} ${styles.sheet}`} aria-label={label}>
    <colgroup>
      <col className={styles.sheetLabel} />
      <col className={styles.sheetFirst} />
      <col className={styles.sheetLabel} />
      <col />
    </colgroup>
    <tbody>{children}</tbody>
  </table>
);

interface CardFactsProps {
  readonly card: Card;
  readonly board: Board;
  readonly meta: BoardMeta | null;
  readonly story: Story | null;
  /** Who did the work and who checked it, where nothing else in the window says so. */
  readonly work: string | null;
  readonly onAnswer: (r: OperationResult) => void;
}

export function CardFacts({ card, board, meta, story, work, onAnswer }: CardFactsProps) {
  const { moveCard, freeCard, openDialog, openTimeline, claims, pulls, saving, economics, economicsError, can } = useKanban();
  const [costsOpen, setCostsOpen] = useState(false);
  const mine = mayChange(can, card);
  const accepted = ACCEPTED_STAGES.includes(card.stage);
  // Handed over or accepted, the card is spoken of by its criteria, the report and the line by the buttons; these two go under the description.
  const inWork = card.stage !== 'verify' && !accepted;
  const [state, next] = (['state', 'next'] as const).map((f) => (inWork && card[f] && !isOutdated(card, f, story) ? card[f] : null));
  // Cards accepted before 0.10.0: an agent could only claim that these words were said, and whoever said them sees the claim here.
  const said = accepted ? acceptedOnWord(card) : null;
  const held = claims[card.id];
  const requests = pulls?.cards[card.id] ?? [];
  const milestone = milestoneOf(board, card.milestone);
  const fixedBy = [...board.cards, ...board.archive].filter((c) => c.fixes === card.id).map((c) => c.id);
  const when = accepted ? acceptedAt(card) : null;
  const decider = when === null ? null : deciderOf(story?.list ?? [], when);

  const data = economics?.cards.find((c) => c.id === card.id) ?? null;
  const counted = (economics?.ledger_updated_at ?? '') !== '';
  const costs = data === null ? null : costsInShort(data);
  const spent = economicsError === null ? (costs?.spent ?? null) : t('not read', 'не прочитано');
  const stageItems = STAGES.map((s) => {
    const refusal = s.id === card.stage ? null : whyNot(board, card, s.id, can);
    return { id: s.id, label: refusal ? `${s.title} - ${t('closed', 'закрыто')}` : s.title, isDisabled: refusal !== null, hint: refusal ?? s.hint };
  });

  return (
    <>
      <Sheet label={t('Card', 'Карточка')}>
        <Pairs
          facts={[
            {
              name: t('Stage', 'Стадия'),
              value: (
                <span className={styles.stageCell}>
                  <span className={styles.stagePick}>
                    <CtbSelect
                      label={t('Stage', 'Стадия')}
                      labelHidden
                      variant="toolbar"
                      items={stageItems}
                      selectedKey={card.stage}
                      isDisabled={saving || !mine}
                      onSelectionChange={(key) => {
                        if (key !== card.stage) void moveCard(card.id, key as StageId, null).then(onAnswer);
                      }}
                    />
                  </span>
                  <span className={styles.factNote}>{t(`in stage for ${inStage(card)}`, `в стадии ${inStage(card)}`)}</span>
                </span>
              ),
            },
            { name: t('Data class', 'Класс данных'), value: dataClassTitle(card.data_class), ...(SENSITIVE_DATA_CLASSES.includes(card.data_class) ? { tone: 'warning' as const } : {}) },
          ]}
        />
        {held ? (
          <Wide name={t('At work', 'В работе у')} mark="held">
            <span className={styles.stageCell}>
              <span>{holderName(held)}</span>
              <span className={styles.factNote}>{t(`last active ${ago(held.last_write)}`, `последнее действие ${ago(held.last_write)}`)}</span>
              {can.write ? (
                <CtbButton variant="quiet" size="sm" isDisabled={saving} onPress={() => void freeCard(card.id).then(onAnswer)}>
                  {t('Free the card', 'Освободить')}
                </CtbButton>
              ) : null}
            </span>
          </Wide>
        ) : null}
        {state ? (
          <Wide name={t('State', 'Состояние')} prose>
            <Points text={state} />
          </Wide>
        ) : null}
        {next ? (
          <Wide name={t('Next', 'Что дальше')} prose>
            <Points text={next} />
          </Wide>
        ) : null}
        <Pairs
          facts={[
            { name: t('Task size', 'Размер задачи'), value: trackTitle(card.track) },
            !can.costs
              ? null
              : {
                  name: t('Spent', 'Потрачено'),
                  value:
                    data === null && economicsError === null ? (
                      none
                    ) : (
                      <button type="button" className={styles.unfold} aria-expanded={costsOpen} title={t('By agents and kinds of tokens', 'По агентам и видам токенов')} aria-label={`${t('Spent', 'Потрачено')}: ${spent ?? t('nothing', 'ничего')}`} onClick={() => setCostsOpen(!costsOpen)} data-kanban-costs-open="">
                        <span>{spent ?? none}</span>
                        <CtbIcon name={costsOpen ? 'chevron-up' : 'chevron-down'} size="sm" />
                      </button>
                    ),
                },
            { name: t('Section', 'Раздел'), value: card.section || none },
            can.costs ? (costs?.expected ?? null) : null,
            { name: t('Date', 'Дата'), value: formatDate(card.date) },
            when !== null && decider !== null
              ? { name: t('Accepted by', 'Кто принял'), value: `${decider} · ${formatDate(when.slice(0, 10))}` }
              : { name: t('Who accepts', 'Кто принимает'), value: card.ok_owner || none },
            hasCriteria(card) && mine && !accepted ? { name: t('Who checks', 'Кто проверяет'), value: <span className={styles.stagePick}><CheckerPick card={card} onAnswer={onAnswer} /></span> } : null,
            (meta?.pdlc_dirs.includes(card.id) ?? false) ? { name: t('Documents', 'Документы'), value: card.docs } : null,
          ]}
        />
        {requests.length > 0 || (pulls?.problem && card.stage === 'verify') ? (
          <Wide name="Pull request" mark="pulls">
            <ul className={styles.pullList}>
              {requests.map((p) => (
                <li key={p.number}>
                  <a href={p.url} target="_blank" rel="noopener noreferrer" title={p.title ?? undefined}>
                    #{p.number}
                  </a>{' '}
                  <span className={pullTrouble(p) ? undefined : styles.factNote} data-trouble={pullTrouble(p) ? '' : undefined}>
                    {pullWords(p)}
                  </span>
                </li>
              ))}
            </ul>
            {pulls?.problem ? <span className={styles.factNote} data-kanban-pulls-problem="">{pulls.problem}</span> : null}
          </Wide>
        ) : null}
        {work === null ? null : (
          <Wide name={t('Work', 'Работа')} mark="work">
            {work}
          </Wide>
        )}
        {decisionsOf(card).length === 0 ? null : (
          <Wide name={t('Decided', 'Решили')} prose>
            <Decisions card={card} />
          </Wide>
        )}
        {card.former_criteria?.length ? (
          <Wide name={t('Former criteria', 'Прежние критерии')} prose>
            <FormerCriteria card={card} />
          </Wide>
        ) : null}
        {milestone === undefined ? null : (
          <Wide name={t('Milestone', 'Точка')} mark="milestone">
            <button
              type="button"
              className={styles.shelfNamed}
              onClick={() => {
                // The window would stand over the scale it leads to.
                if (openDialog(null)) openTimeline(milestone.id);
              }}
            >
              {milestone.title}
            </button>{' '}
            <span className={styles.factNote}>{milestoneDay(milestone)}</span>
          </Wide>
        )}
        {card.fixes ? (
          <Wide name={t('Fixes', 'Что исправляет')} mark="fixes">
            <Inline text={card.fixes} />
          </Wide>
        ) : null}
        {fixedBy.length > 0 ? (
          <Wide name={t('Fixed in', 'Исправления')} mark="fixed-by">
            <Inline text={fixedBy.join(', ')} />
          </Wide>
        ) : null}
        {said === null ? null : (
          <Wide name={t('Accepted by an agent, quoting', 'Принял агент, со слов')} prose mark="accepted-word">
            {said}
          </Wide>
        )}
        {card.source ? (
          <Wide name={t('Imported from', 'Перенесена из')}>
            {card.source.system}: {card.source.ref}
          </Wide>
        ) : null}
      </Sheet>
      {can.costs && costsOpen ? <EconomicsBlock data={data} config={economics?.config ?? null} counted={counted} error={economicsError} /> : null}
    </>
  );
}
