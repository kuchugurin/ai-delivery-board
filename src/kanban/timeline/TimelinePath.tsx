// The timeline in a narrow window: the same milestones from top to bottom, today is a line across. Nothing is carried here: a press on the date opens its menu, and the first things
// there move it.
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbIcon } from '../../design-system';
import { goesOn, isAccepted, stageTitle } from '../../domain/board';
import type { Board, Card } from '../../domain/board';
import type { Forecast } from '../../domain/outlook';
import { dayOfMilestone } from '../../domain/timeline';
import { t } from '../../i18n';
import kanban from '../Kanban.module.css';
import { againWords, factsOf, foldedOf, isAgain, isWaiting } from './plan';
import type { Plan, Stop } from './plan';
import { LOOSE, OFF, PASSED, Squares, Word, acceptedOf, kindOf, nodeWords, stageHint } from './TimelineRows';
import type { Does } from './TimelineRows';
import type { TimelineDialog } from './TimelineDialogs';
import type { Asks } from './TimelineTable';
import { stepsOf, verdictOf } from './verdict';
import { bandWords, dayShort, forecastWords } from './words';
import styles from './Timeline.module.css';

export interface TimelinePathProps {
  readonly board: Board;
  readonly plan: Plan;
  readonly today: string;
  /** The forecasts as they are, and with the days that are tried now. */
  readonly calm: ReadonlyMap<string, Forecast>;
  readonly said: ReadonlyMap<string, Forecast>;
  readonly open: Pick<ReadonlySet<string>, 'has'>;
  readonly lead: boolean;
  readonly held: (card: string) => boolean;
  readonly copied: string | null;
  readonly does: Does;
  readonly asks: Asks;
  readonly ask: (dialog: TimelineDialog) => void;
}

export function TimelinePath({ board, plan, today, calm, said, open, lead, held, copied, does, asks, ask }: TimelinePathProps) {
  const showPassed = open.has(PASSED);
  const way = [...(showPassed ? plan.passed : []), ...plan.stops.filter((s) => s.standing !== 'cancelled')];
  const ahead = way.findIndex((s) => dayOfMilestone(s.m) >= today);
  const walked = (s: Stop | undefined) => (s?.standing === 'reached' ? '' : undefined);
  const steps = useMemo(
    () => new Map(lead ? plan.stops.filter((s) => open.has(s.m.id) && verdictOf(s.m, s.standing, calm.get(s.m.id), today, lead)?.needsHelp).map((s) => [s.m.id, stepsOf(board, s.m, s.parts, today)]) : []),
    [board, plan, open, calm, today, lead],
  );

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
            <span data-yours={isWaiting(card) ? '' : undefined} data-done={isAccepted(card.stage) ? '' : undefined} title={stageHint(card)}>
              {stageTitle(card.stage)}
            </span>
          </button>
          {lead && !('shelf' in card) ? (
            <button type="button" className={`${kanban.rowMenu} ${styles.dots}`} aria-label={t(`Actions with ${card.id}`, `Действия с ${card.id}`)} aria-haspopup="menu" data-kanban-card-menu={card.id} onClick={(e) => does.cardMenu(card, e.currentTarget)}>
              <CtbIcon name="more" size="sm" />
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );

  const stopOf = (s: Stop) => {
    const { m, parts, standing } = s;
    const [forecast, day, i] = [said.get(m.id), dayOfMilestone(m), way.indexOf(s)];
    const [kind, isOpen, next] = [kindOf(standing, forecast), open.has(m.id) && s.cards.length > 0, way[i + 1]];
    const again = isAgain(s);
    const facts = isOpen ? factsOf(s, lead, held) : { waits: '', still: '' };
    const { accepted, rest } = foldedOf(s.cards);
    const words = nodeWords(m, day, forecast, parts.open.length, today);
    const verdict = verdictOf(m, standing, forecast, today, lead);
    const helps = (isOpen ? steps.get(m.id) : undefined) ?? [];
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
        {i > 0 ? <i className={styles.fromAbove} data-walked={walked(s)} /> : null}
        {i >= 0 && next ? <i className={styles.toBelow} data-walked={walked(next)} /> : null}
        <span className={styles.node} data-kind={kind} />
        <div className={styles.words}>
          {s.cards.length > 0 ? (
            <button type="button" className={styles.what} aria-expanded={isOpen} onClick={() => does.fold(m.id)}>
              {m.title}
            </button>
          ) : (
            <span className={styles.what}>{m.title}</span>
          )}
          {standing === 'reached' && !again ? null : (
            <div className={styles.values}>
              <Squares cards={[...parts.accepted, ...parts.open]} />
              {again ? (
                <span className={styles.verdict} data-tone="strong">
                  {againWords(parts.open.length)}
                </span>
              ) : standing === 'accepted' && lead ? (
                <CtbButton variant="secondary" size="sm" onPress={() => asks.reach(m)}>
                  {t('Reached', 'Точка пройдена')}
                </CtbButton>
              ) : (
                <Word verdict={verdict} />
              )}
            </div>
          )}
          {goesOn(m) && forecast?.likely ? <span title={forecastWords(forecast, parts.open.length, today)}>{bandWords(forecast, today)}</span> : null}
        </div>
        {lead ? (
          <button type="button" className={`${kanban.rowMenu} ${styles.dots}`} aria-label={t(`Actions with "${m.title}"`, `Действия с "${m.title}"`)} aria-haspopup="menu" data-timeline-menu={m.id} onClick={(e) => asks.menu(m, e.currentTarget)}>
            <CtbIcon name={copied === m.id ? 'check' : 'more'} size="sm" />
          </button>
        ) : null}
        {isOpen
          ? cards(open.has(acceptedOf(m.id)) ? [...accepted, ...rest] : rest, (
              <>
                {helps.map((step) => (
                  <li key={step.kind} className={styles.helpLine}>
                    <button type="button" data-timeline-step={step.kind} onClick={() => asks.help(m, step)}>
                      <span>{step.text}</span>
                      <span>{step.verdict?.text}</span>
                    </button>
                  </li>
                ))}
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
    <li key="today" className={styles.todayLine} data-timeline-now="">
      {ahead > 0 ? <i data-walked={walked(way[ahead])} /> : null}
      <span>{t('today', 'сегодня')}</span>
    </li>
  );
  return (
    <ul className={styles.path}>
      {lead ? (
        <li className={styles.planLine}>
          {t('Milestones', 'Контрольные точки')}
          <button type="button" className={`${kanban.rowMenu} ${styles.dots}`} aria-label={t('Actions with the plan', 'Действия с планом')} aria-haspopup="menu" data-timeline-menu="" onClick={(e) => asks.menu(null, e.currentTarget)}>
            <CtbIcon name={copied === '' ? 'check' : 'more'} size="sm" />
          </button>
        </li>
      ) : null}
      {plan.passed.length > 0 ? <li className={styles.plainLine}>{fold(PASSED, t(`Reached · ${plan.passed.length}`, `Пройдено · ${plan.passed.length}`))}</li> : null}
      {way.flatMap((s, i) => (i === ahead ? [line, stopOf(s)] : [stopOf(s)]))}
      {ahead < 0 ? line : null}
      {plan.stops.filter((s) => s.standing === 'cancelled').map(stopOf)}
      {lead ? (
        <li className={styles.plainLine}>
          <CtbButton variant="quiet" size="sm" data-timeline-new="" onPress={() => ask({ kind: 'new' })}>
            <CtbIcon name="plus" size="sm" />
            {t('New milestone', 'Новая точка')}
          </CtbButton>
        </li>
      ) : null}
      {plan.loose.length > 0 ? (
        <li className={styles.plainLine}>
          {fold(LOOSE, t(`No milestone · ${plan.loose.length}`, `Без точки · ${plan.loose.length}`))}
          {open.has(LOOSE) ? cards(plan.loose) : null}
        </li>
      ) : null}
      {plan.off.length > 0 ? <li className={styles.plainLine}>{fold(OFF, t(`Cancelled · ${plan.off.length}`, `Отменено · ${plan.off.length}`))}</li> : null}
      {open.has(OFF) ? plan.off.map(stopOf) : null}
    </ul>
  );
}
