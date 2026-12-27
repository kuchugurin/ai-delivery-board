// The timeline in a narrow window: the same milestones from top to bottom, today is a line across. Nothing is carried here: a press on the date opens the window that moves it.
import type { ReactNode } from 'react';
import { CtbButton, CtbIcon } from '../../design-system';
import { goesOn, stageTitle } from '../../domain/board';
import type { Card, Milestone } from '../../domain/board';
import type { Forecast } from '../../domain/outlook';
import { dayOfMilestone } from '../../domain/timeline';
import { t } from '../../i18n';
import kanban from '../Kanban.module.css';
import { againWords, factsOf, foldedOf, isAgain, isWaiting } from './plan';
import type { Plan, Stop } from './plan';
import { EARLIER, LOOSE, acceptedOf, isBegun, kindOf, nodeWords, stageHint } from './TimelineRows';
import type { Does } from './TimelineRows';
import type { TimelineDialog } from './TimelineDialogs';
import { dayShort, forecastCell, forecastWords } from './words';
import styles from './Timeline.module.css';

export interface TimelinePathProps {
  readonly plan: Plan;
  readonly today: string;
  readonly said: ReadonlyMap<string, Forecast>;
  readonly open: Pick<ReadonlySet<string>, 'has'>;
  readonly lead: boolean;
  readonly held: (card: string) => boolean;
  readonly copied: string | null;
  readonly does: Does;
  readonly ask: (dialog: TimelineDialog) => void;
  readonly reach: (m: Milestone) => void;
  /** `null`: the menu of the whole plan. */
  readonly menu: (m: Milestone | null, anchor: Element) => void;
}

export function TimelinePath({ plan, today, said, open, lead, held, copied, does, ask, reach, menu }: TimelinePathProps) {
  const showEarlier = plan.earlier.length > 0 && open.has(EARLIER);
  const stops = showEarlier ? plan.all : plan.stops;
  const way = stops.filter((s) => s.standing !== 'cancelled');
  const ahead = way.findIndex((s) => dayOfMilestone(s.m) >= today);
  const walked = (s: Stop | undefined) => (s?.standing === 'reached' ? '' : undefined);

  const fold = (row: string, words: string) => (
    <button type="button" className={styles.foldLine} aria-expanded={open.has(row)} onClick={() => does.fold(row)}>
      <CtbIcon name={open.has(row) ? 'chevron-down' : 'chevron-right'} size="sm" />
      {words}
    </button>
  );
  const cards = (list: readonly Card[], before?: ReactNode) => (
    <ul className={styles.cards}>
      {before}
      {list.map((card) => (
        <li key={card.id}>
          <button type="button" className={styles.cardLine} onClick={() => does.open(card.id)} data-timeline-card={card.id}>
            <span className={styles.name}>{card.title}</span>
            <span data-yours={isWaiting(card) ? '' : undefined} title={stageHint(card)}>
              {stageTitle(card.stage)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  const stopOf = (s: Stop) => {
    const { m, parts, standing } = s;
    const [forecast, day, i] = [said.get(m.id), dayOfMilestone(m), way.indexOf(s)];
    const [kind, isOpen, next] = [kindOf(standing, forecast), open.has(m.id) && s.cards.length > 0, way[i + 1]];
    const [all, again] = [parts.open.length + parts.accepted.length, isAgain(s)];
    const facts = isOpen ? factsOf(s, lead, held) : { waits: '', still: '' };
    const { accepted, rest } = foldedOf(s.cards);
    const words = nodeWords(m, day, forecast, parts.open.length, today);
    const said_ = forecastCell(forecast, parts.open.length, today);
    return (
      <li key={m.id} className={styles.stopLine} data-kind={kind} data-goes={goesOn(m) ? '' : undefined} data-timeline-group={m.id}>
        {lead && goesOn(m) ? (
          <button type="button" className={styles.date} title={words} aria-label={`${m.title}: ${words}`} onClick={() => ask({ kind: 'shift', id: m.id })}>
            {dayShort(day, today)}
          </button>
        ) : (
          <span role="img" className={styles.date} title={words} aria-label={`${m.title}: ${words}`}>
            {dayShort(day, today)}
          </span>
        )}
        {i > 0 ? <i className={styles.up} data-walked={walked(s)} /> : null}
        {i >= 0 && next ? <i className={styles.down} data-walked={walked(next)} /> : null}
        <span className={styles.node} data-kind={kind} data-begun={isBegun(standing) ? '' : undefined} />
        <div className={styles.words}>
          {s.cards.length > 0 ? (
            <button type="button" className={styles.what} aria-expanded={isOpen} onClick={() => does.fold(m.id)}>
              {m.title}
            </button>
          ) : (
            <span className={styles.what}>{m.title}</span>
          )}
          {(standing === 'reached' && !again) || (all === 0 && said_ === '') ? null : (
            <div className={styles.values}>
              {all > 0 ? <span>{`${parts.accepted.length}/${all}`}</span> : null}
              {again ? (
                <span>{againWords(parts.open.length)}</span>
              ) : standing === 'accepted' && lead ? (
                <CtbButton variant="secondary" size="sm" onPress={() => reach(m)}>
                  {t('Reached', 'Точка пройдена')}
                </CtbButton>
              ) : said_ === '' ? null : (
                <span data-late={kind === 'late' ? '' : undefined} title={forecastWords(forecast, parts.open.length, today)}>
                  {said_}
                </span>
              )}
            </div>
          )}
        </div>
        {lead ? (
          <button type="button" className={`${kanban.rowMenu} ${styles.dots}`} aria-label={t(`Actions with "${m.title}"`, `Действия с "${m.title}"`)} aria-haspopup="menu" data-timeline-menu={m.id} onClick={(e) => menu(m, e.currentTarget)}>
            <CtbIcon name={copied === m.id ? 'check' : 'more'} size="sm" />
          </button>
        ) : null}
        {isOpen
          ? cards(open.has(acceptedOf(m.id)) ? [...accepted, ...rest] : rest, (
              <>
                {facts.waits || (facts.still && !again) ? (
                  <li className={styles.factsLine}>
                    {facts.waits ? <span>{facts.waits}</span> : null}
                    {facts.still && !again ? <span>{facts.still}</span> : null}
                  </li>
                ) : null}
                {accepted.length > 0 ? <li>{fold(acceptedOf(m.id), t(`Accepted: ${accepted.length}`, `Принято: ${accepted.length}`))}</li> : null}
              </>
            ))
          : null}
      </li>
    );
  };

  const line = (
    <li key="today" className={styles.todayLine} data-timeline-today="">
      {ahead > 0 ? <i data-walked={walked(way[ahead])} /> : null}
      <span>{t('today', 'сегодня')}</span>
    </li>
  );
  return (
    <ul className={styles.path}>
      {lead ? (
        <li className={styles.planLine}>
          {t('Milestones', 'Контрольные точки')}
          <button type="button" className={`${kanban.rowMenu} ${styles.dots}`} aria-label={t('Actions with the plan', 'Действия с планом')} aria-haspopup="menu" data-timeline-menu="" onClick={(e) => menu(null, e.currentTarget)}>
            <CtbIcon name={copied === '' ? 'check' : 'more'} size="sm" />
          </button>
        </li>
      ) : null}
      {plan.earlier.length > 0 ? <li className={styles.plainLine}>{fold(EARLIER, t(`Reached earlier: ${plan.earlier.length}`, `Пройдено раньше: ${plan.earlier.length}`))}</li> : null}
      {way.flatMap((s, i) => (i === ahead ? [line, stopOf(s)] : [stopOf(s)]))}
      {ahead < 0 ? line : null}
      {stops.filter((s) => s.standing === 'cancelled').map(stopOf)}
      {plan.loose.length > 0 ? (
        <li className={styles.plainLine}>
          {fold(LOOSE, t(`No milestone · ${plan.loose.length}`, `Без точки · ${plan.loose.length}`))}
          {open.has(LOOSE) ? cards(plan.loose) : null}
        </li>
      ) : null}
    </ul>
  );
}
