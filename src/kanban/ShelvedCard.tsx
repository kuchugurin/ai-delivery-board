// A card in the archive or the trash, as it is read: how it got there (why, who and when, by which stages) and what is in it.
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { ACCEPTED_STAGES, acceptedAt, decisionsOf, hasCriteria, isAccepted, stageTitle } from '../domain/board';
import type { Board, ShelfId, ShelvedCard as Shelved } from '../domain/board';
import { formatTokens, totalTokens } from '../domain/economics';
import { cardsNamedIn } from '../domain/mentions';
import { locale, t } from '../i18n';
import { modelTitle, moneyPhrase } from './EconomicsBlock';
import { HandOverBlock } from './HandOverBlock';
import { dataClassTitle, formatDate, trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { Decisions, FormerCriteria } from './QuestionBlock';
import { Inline, MissingText, Points, RecordView } from './RecordView';
import { RequirementsBlock } from './RequirementsBlock';
import { deciderOf, personName, useStory } from './story';
import { agentName } from './whoDid';
import styles from './Kanban.module.css';

const day = (iso: string) => formatDate(iso.slice(0, 10));
/** The log line is written right after the board, so the two times differ by moments. */
const SAME_WRITE = 60_000;

const placeTitle = (place: string): string =>
  place === 'trash' ? t('trash', 'корзина') : place === 'archive' ? t('archive', 'архив') : stageTitle(place as Shelved['stage']);

/** "Inbox 01.11.2026 → Build 05.12.2026 → trash 18.12.2026". */
function pathOf(card: Shelved): { readonly place: string; readonly at: string }[] {
  const [first] = card.history;
  return [{ place: first?.from ?? card.shelf.from, at: card.created_at }, ...card.history.map((h) => ({ place: h.to, at: h.at }))];
}

/** Where a card named in the reason is now. */
function placeOf(board: Board, id: string): string {
  const card = board.cards.find((c) => c.id === id);
  if (card) return stageTitle(card.stage);
  return placeTitle(board.archive.some((c) => c.id === id) ? 'archive' : 'trash');
}

function Row({ name, prose, children }: { readonly name: string; readonly prose?: boolean; readonly children: ReactNode }) {
  return (
    <tr data-prose={prose ? '' : undefined}>
      <th scope="row">{name}</th>
      <td>{children}</td>
    </tr>
  );
}

export function ShelvedCard({ card, board, shelf, actions }: { readonly card: Shelved; readonly board: Board; readonly shelf: ShelfId; readonly actions: ReactNode }) {
  const { tenant, activity, economics, openCardRef } = useKanban();
  const story = useStory(tenant, card);
  const { reason, at } = card.shelf;
  const named = cardsNamedIn(reason ?? '', board, tenant).filter((c) => c.id !== card.id);
  const logged = activity?.shelved[card.id];
  const by = logged && Math.abs(Date.parse(logged.at) - Date.parse(at)) < SAME_WRITE ? logged : null;
  const who = by === null ? null : by.actor === 'human' ? personName(by) : [agentName(by.agent?.name ?? ''), by.agent?.model ? modelTitle(economics?.config ?? null, by.agent.model) : null].filter(Boolean).join(' · ');
  const spend = economics?.cards.find((c) => c.id === card.id)?.actual;
  const done = card.criteria.filter((c) => c.done).length;
  const when = ACCEPTED_STAGES.includes(card.stage) ? acceptedAt(card) : null;
  const decider = when === null ? null : deciderOf(story?.list ?? [], when);

  return (
    <article className={styles.panel} data-kanban-shelved={card.id}>
      <header className={styles.viewHead}>
        <h3 className={styles.viewTitle}>{card.title}</h3>
        <div className={styles.shelfButtons}>{actions}</div>
        <table className={`${styles.grid} ${styles.sheet}`} aria-label={shelf === 'trash' ? t('How it got into the trash', 'Как попала в корзину') : t('How it got into the archive', 'Как попала в архив')} data-kanban-shelf-how="">
          <tbody>
            {shelf === 'trash' ? (
              <Row name={t('Why', 'Почему')} prose>
                {reason ? <Inline text={reason} /> : <span className={styles.factNote}>{t('no reason written', 'причина не записана')}</span>}
              </Row>
            ) : null}
            {named.length > 0 ? (
              <Row name={t('It speaks of', 'О чём речь')}>
                <ul className={styles.pullList}>
                  {named.map((c) => (
                    <li key={c.id}>
                      <button type="button" className={styles.shelfNamed} onClick={() => openCardRef(c.id)} data-kanban-shelf-named={c.id}>
                        {c.id}
                      </button>{' '}
                      {c.title} <span className={styles.factNote}>· {placeOf(board, c.id)}</span>
                    </li>
                  ))}
                </ul>
              </Row>
            ) : null}
            <Row name={t('When and by whom', 'Когда и кто')}>
              {new Date(at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}
              {' · '}
              {who ?? <span className={styles.factNote}>{t('who is not recorded', 'автор не записан')}</span>}
            </Row>
            <Row name={t('Its way', 'Путь')}>
              {pathOf(card).map((step, i) => (
                <Fragment key={i}>
                  {i > 0 ? ' → ' : null}
                  <span className={styles.shelfStep}>
                    {placeTitle(step.place)} <span className={styles.factNote}>{day(step.at)}</span>
                  </span>
                </Fragment>
              ))}
            </Row>
          </tbody>
        </table>
      </header>

      {card.record ? (
        <section className={styles.viewSection} aria-label={t('Description', 'Описание')}>
          <h4 className={styles.recordHead}>
            <span className={styles.recordHeadMain}>{t('Description', 'Описание')}</span>
          </h4>
          <RecordView text={card.record} />
        </section>
      ) : (
        <MissingText card={card} />
      )}

      {hasCriteria(card) ? (
        <section className={styles.viewSection} aria-label={t('Acceptance criteria', 'Критерии приёмки')}>
          <h4 className={styles.recordHead}>
            <span className={styles.recordHeadMain}>{t('Acceptance criteria', 'Критерии приёмки')}</span> · {t(`${done} of ${card.criteria.length}`, `${done} из ${card.criteria.length}`)}
          </h4>
          <RecordView text={card.criteria.map((c) => `- [${c.done ? 'x' : ' '}] ${c.text.replace(/\s*\n\s*/g, ' ')}`).join('\n')} />
        </section>
      ) : null}

      {/* Of work that was not accepted there is nothing to say: what it broke never came in. */}
      {isAccepted(card.stage) ? <RequirementsBlock key={`held-${card.id}`} card={card} board={board} authors={[]} former={false} /> : null}

      <HandOverBlock key={`hand-over-${card.id}`} card={card} story={story} />

      <table className={`${styles.grid} ${styles.sheet}`} aria-label={t('Card', 'Карточка')}>
        <tbody>
          {card.state ? (
            <Row name={t('State', 'Состояние')} prose>
              <Points text={card.state} />
            </Row>
          ) : null}
          {card.next ? (
            <Row name={t('Next', 'Что дальше')} prose>
              <Points text={card.next} />
            </Row>
          ) : null}
          {decisionsOf(card).length > 0 ? (
            <Row name={t('Decided', 'Решили')} prose>
              <Decisions card={card} />
            </Row>
          ) : null}
          {card.former_criteria?.length ? (
            <Row name={t('Former criteria', 'Прежние критерии')} prose>
              <FormerCriteria card={card} />
            </Row>
          ) : null}
          {card.section ? <Row name={t('Section', 'Раздел')}>{card.section}</Row> : null}
          <Row name={t('Task size', 'Размер задачи')}>{trackTitle(card.track)}</Row>
          <Row name={t('Data class', 'Класс данных')}>{dataClassTitle(card.data_class)}</Row>
          {when !== null && decider !== null ? (
            <Row name={t('Accepted by', 'Кто принял')}>
              {decider} · {day(when)}
            </Row>
          ) : card.ok_owner ? (
            <Row name={t('Who accepts', 'Кто принимает')}>{card.ok_owner}</Row>
          ) : null}
          {spend && totalTokens(spend.tokens) > 0 ? (
            <Row name={t('Spent', 'Потрачено')}>
              {formatTokens(totalTokens(spend.tokens))} {t('tokens', 'токенов')} · {moneyPhrase(spend)}
            </Row>
          ) : null}
          {card.source ? (
            <Row name={t('Imported from', 'Перенесена из')}>
              {card.source.system}: {card.source.ref}
            </Row>
          ) : null}
        </tbody>
      </table>
    </article>
  );
}
