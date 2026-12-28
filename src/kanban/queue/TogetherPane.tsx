// Calm work of one project, accepted with one press (domain/together.ts). Before the press the person sees everything the agents have decided by themselves,
// opens any card and leaves out what they want to look at by itself. After it: what was accepted, and what has stayed and why.
import { useEffect } from 'react';
import { CtbButton, CtbCheckbox, CtbLoadingState } from '../../design-system';
import { ownDecisionsOf } from '../../domain/board';
import type { Card } from '../../domain/board';
import { lineKey } from '../../domain/waiting';
import type { WaitingLine } from '../../domain/waiting';
import { count, t } from '../../i18n';
import { keepFocus } from '../focus';
import { useKanban } from '../KanbanProvider';
import type { TogetherResult } from '../KanbanProvider';
import { useRefused } from './useRefused';
import { agentName, whoDid } from '../whoDid';
import { Frame, Next } from './Frame';
import { rowWord } from './lines';
import type { Decided } from './lines';
import card_ from '../Kanban.module.css';
import styles from './Queue.module.css';

const NOTHING_APART = new Map<string, never>();
const metOf = (card: Pick<Card, 'criteria'>): string => t(`${card.criteria.filter((c) => c.done).length} of ${card.criteria.length}`, `${card.criteria.filter((c) => c.done).length} из ${card.criteria.length}`);
/** Of every hand-over: after a return the agent names only what it has decided since. */
const ownOf = (card: Pick<Card, 'history'>): string[] => [...new Set(ownDecisionsOf(card).flatMap((x) => x.list))];

interface TogetherPaneProps {
  /** The cards of the group that still wait, as the list knows them now. */
  readonly lines: readonly WaitingLine[];
  /** Left out by the person, by the keys of the lines. */
  readonly out: ReadonlySet<string>;
  readonly onPick: (line: WaitingLine, on: boolean) => void;
  readonly onLook: (line: WaitingLine) => void;
  /** So many more could be accepted with these since the list was opened. */
  readonly more: number;
  readonly onMore: () => void;
  readonly onDone: (result: TogetherResult) => void;
}

export function TogetherPane({ lines, out, onPick, onLook, more, onMore, onDone }: TogetherPaneProps) {
  const { board, can, changedSince, acceptTogether, saving } = useKanban();
  const { press, error, refuse } = useRefused();
  if (board === null) {
    return (
      <Frame title={t('Accept together', 'Принять вместе')}>
        <CtbLoadingState label={t('Reading the cards…', 'Читаю карточки…')} />
      </Frame>
    );
  }
  const rows = lines.flatMap((line) => {
    const card = board.cards.find((c) => c.id === line.id);
    if (card === undefined) return [];
    // It has changed while the list was open, or it is not calm any more: it does not go with this press.
    const news = changedSince(card.id);
    const word = news !== null ? t('changed', 'изменилась') : line.alone ? rowWord(line, NOTHING_APART).word : null;
    return [{ line, card, news, word, on: word === null && !out.has(lineKey(line)) }];
  });
  const picked = rows.filter((r) => r.on);
  const rest = rows.length - picked.length;
  const people = rows.some(({ card }) => card.criteria.some((c) => c.checked_by === null));
  const who = whoDid({ criteria: rows.flatMap(({ card }) => card.criteria) }, [...new Map(rows.flatMap(({ line: { agent } }) => (agent === null ? [] : [[agentName(agent), agent] as const]))).values()], can.folder);
  const accept = () =>
    // Those that have changed are asked for as well: the answer says what has changed, and that is what the person reads next.
    void acceptTogether(rows.filter((r) => r.on || r.news !== null).map((r) => r.card.id)).then((r) => {
      if (r.accepted.length > 0) return onDone(r);
      refuse(r.message);
      keepFocus('[data-queue-accept-all]');
    });
  return (
    <Frame
      title={t('Accept together', 'Принять вместе')}
      footer={
        <section className={card_.decision} {...press} aria-label={t('Your decision', 'Ваше решение')} data-queue-together={picked.length}>
          <div className={card_.decisionRow}>
            <p className={card_.decisionSaid}>{rest > 0 ? <>{t('Left to accept one by one', 'Останется принять по одной')}: <strong>{rest}</strong></> : who}</p>
            <div className={card_.decisionButtons}>
              <CtbButton variant="primary" size="sm" className={styles.counted} isDisabled={saving || picked.length === 0} onPress={accept} data-queue-accept-all="">
                {picked.length === 0 ? t('Accept', 'Принять') : t(`Accept ${picked.length}`, `Принять ${picked.length}`)}
              </CtbButton>
            </div>
          </div>
          {error}
        </section>
      }
    >
      <p className={styles.said}>
        {people
          ? t('Another agent or a person has checked the criteria', 'Критерии проверил другой агент или человек')
          : t('Another agent has checked the criteria', 'Критерии проверил другой агент')}
        {t(
          ', the checks themselves have not changed, and nothing that was accepted before is broken. Read what the agents have decided by themselves.',
          ', сами проверки не менялись, принятое раньше не сломано. Прочтите, что агенты решили сами.',
        )}
      </p>
      <ul className={styles.many} aria-label={t('What is accepted together', 'Что принимается вместе')}>
        {rows.map(({ line, card, news, word, on }) => (
          <li key={lineKey(line)} data-out={on ? undefined : ''} data-queue-member={card.id}>
            <CtbCheckbox labelHidden isSelected={on} isDisabled={word !== null || saving} onChange={(yes) => onPick(line, yes)}>
              {card.title}
            </CtbCheckbox>
            <button type="button" className={styles.member} onClick={() => onLook(line)} data-queue-look={card.id}>
              <span className={styles.memberId}>{card.id}</span>
              <span className={styles.memberTitle}>{card.title}</span>
              <span className={styles.memberWord} data-tone={word === null ? undefined : 'alone'}>
                {word ?? metOf(card)}
              </span>
              {news === null ? null : <span className={styles.memberSaid}>{news}</span>}
              {ownOf(card).map((own) => (
                <span key={own} className={styles.memberSaid} data-queue-own="">
                  {t('The agent decided by itself: ', 'Агент решил сам: ')}
                  {own}
                </span>
              ))}
            </button>
          </li>
        ))}
      </ul>
      {more === 0 ? null : (
        <p className={styles.said}>
          {t('Handed over meanwhile and calm as well: ', 'Тем временем сдали ещё спокойных: ')}
          {more}.{' '}
          <CtbButton variant="quiet" size="sm" onPress={onMore} data-queue-more="">
            {t('Add them', 'Добавить')}
          </CtbButton>
        </p>
      )}
    </Frame>
  );
}

/** While the list or one of its cards is open, the board keeps in mind how the cards were when the person began to read. */
export function Reading({ ids }: { readonly ids: readonly string[] }) {
  const { readTogether } = useKanban();
  useEffect(() => {
    readTogether(ids);
    return () => readTogether([]);
  }, [ids, readTogether]);
  return null;
}

/** What one press has done. */
export function SettledPane({ decided, onLook, next }: { readonly decided: Decided; readonly onLook: (line: WaitingLine) => void; readonly next: (() => void) | null }) {
  const cards = decided.cards ?? [];
  return (
    <Frame title={`${t('Accepted', 'Принято')}: ${count(cards.length, ['task', 'tasks'], ['задача', 'задачи', 'задач'])}`} footer={next === null ? null : <div className={card_.decisionButtons}><Next onNext={next} /></div>}>
      {(decided.stayed ?? []).map(({ line, words }) => (
        <p key={lineKey(line)} className={styles.said} data-queue-stayed={line.id}>
          <strong>{t(`${line.id} has stayed.`, `${line.id} осталась.`)}</strong> {words}
        </p>
      ))}
      {cards.length > 1 ? <p className={styles.said}>{t('The history of each card says that it was accepted together with others.', 'В истории каждой карточки записано, что её приняли вместе с другими.')}</p> : null}
      <ul className={styles.many} aria-label={t('What was accepted', 'Что принято')}>
        {cards.map((line) => (
          <li key={lineKey(line)} data-settled="">
            <button type="button" className={styles.member} onClick={() => onLook(line)} data-queue-look={line.id}>
              <span className={styles.memberId}>{line.id}</span>
              <span className={styles.memberTitle}>{line.title}</span>
              <span className={styles.memberWord}>{t('accepted', 'принята')}</span>
            </button>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
