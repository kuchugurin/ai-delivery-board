// The answers first: what is spent, what a task usually costs, what is ahead; then where the money went and what stands out.
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { CtbEmptyState } from '../design-system';
import type { CtbFieldInfoText } from '../design-system';
import { MIN_HISTORY, formatUsd, formatUsdAbout, formatUsdShort, totalTokens } from '../domain/economics';
import type { AgentProfile, EconomicsReport } from '../domain/economics';
import { insightsOf } from '../domain/insights';
import type { Fate, Insights } from '../domain/insights';
import { count, lang, locale, t } from '../i18n';
import { Bar, Block, Info, Parts } from './CostsParts';
import { trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import styles from './Economics.module.css';

const TOP = 8;
const cards = (n: number) => count(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);
const times = (x: number) => x.toLocaleString(locale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 });

const howSpent = () => [
  {
    term: t('Whose tokens', 'Чьи токены'),
    text: t('They go to the card the agent touched next on the board, the tail of a session to the last one.', 'Отходят карточке, которую агент тронул на доске следующей, хвост сессии - последней.'),
  },
  {
    term: t('Subscription', 'Подписка'),
    text: t('It does not pay per token. Its number is the price of the same usage through the API, for comparison.', 'За токены не платит. Её цифра - цена того же расхода по API, для сравнения.'),
  },
];
const howUsual = () =>
  t('The median of accepted cards with spend: half of them cost less, half cost more.', 'Медиана принятых карточек с расходом: половина обошлась дешевле, половина дороже.');
const howAhead = () => [
  {
    term: t('One card', 'Одна карточка'),
    text: t('Its estimate, and without one the usual cost of its size, less what it has already spent.', 'Её оценка, а без неё обычная цена её размера, за вычетом уже потраченного.'),
  },
  { term: t('The sum', 'Сумма'), text: t('All open cards, from Inbox to Verify.', 'Все открытые карточки, от Inbox до Verify.') },
  { term: t('The agent', 'Агент'), text: t('Choose another one under "Agents".', 'Другого можно выбрать в "Агентах".') },
];

function Figure({ id, title, info, value, note }: { readonly id: string; readonly title: string; readonly info: CtbFieldInfoText; readonly value: string; readonly note: ReactNode }) {
  return (
    <div className={styles.figure} data-kanban-costs-figure={id}>
      <dt>
        {title} <Info title={title} info={info} />
      </dt>
      <dd>
        <span className={styles.figureValue}>{value}</span>
        <span className={styles.figureNote}>{note}</span>
      </dd>
    </div>
  );
}

const FATE: Readonly<Record<Fate, { readonly title: () => string; readonly hint: (n: number) => string }>> = {
  accepted: { title: () => t('Accepted', 'Принято'), hint: cards },
  waiting: { title: () => t('Waits for your OK', 'Ждёт вашей приёмки'), hint: cards },
  open: { title: () => t('In work', 'В работе'), hint: cards },
  outside: { title: () => t('Outside cards', 'Мимо карточек'), hint: () => t('sessions without a card', 'сессии без карточки') },
  dropped: { title: () => t('Thrown away', 'Выброшено'), hint: cards },
};

function Sections({ sections }: { readonly sections: Insights['sections'] }) {
  const rest = sections.slice(TOP);
  const tail = rest.reduce((s, x) => ({ spent: s.spent + x.spent, ahead: s.ahead + x.ahead, cards: s.cards + x.cards }), { spent: 0, ahead: 0, cards: 0 });
  const rows = [
    ...sections.slice(0, TOP).map((s) => ({ ...s, name: s.section || t('No section', 'Без раздела') })),
    ...(rest.length ? [{ ...tail, section: '\n', name: t(`${rest.length} more`, `ещё ${rest.length}`) }] : []),
  ];
  const max = Math.max(0, ...rows.map((r) => r.spent + r.ahead));
  return (
    <ul className={styles.rows}>
      {rows.map((r) => (
        <li key={r.section} className={styles.row} title={t(`${r.name}: spent ${formatUsd(r.spent)}, ahead ${formatUsdAbout(r.ahead)}, ${cards(r.cards)}`, `${r.name}: потрачено ${formatUsd(r.spent)}, впереди ${formatUsdAbout(r.ahead)}, ${cards(r.cards)}`)}>
          <span className={styles.rowName} data-rest={r.section === '\n' ? '' : undefined}>{r.name}</span>
          <Bar value={r.spent} more={r.ahead} max={max} />
          <span className={styles.rowValue}>{formatUsdShort(r.spent)}</span>
        </li>
      ))}
    </ul>
  );
}

function Weeks({ weeks }: { readonly weeks: Insights['weeks'] }) {
  const max = Math.max(0, ...weeks.map((w) => w.usd));
  const day = new Intl.DateTimeFormat(lang() === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const name = (start: string) => day.format(new Date(`${start}T00:00:00Z`)).replace('.', '');
  return (
    <table className={styles.weeks}>
      <tbody>
        <tr className={styles.weekBars}>
          <th scope="row">{t('Spent', 'Потрачено')}</th>
          {weeks.map((w) => (
            <td key={w.start}>
              <span className={styles.weekColumn}>
                <span className={styles.weekValue}>{w.usd > 0 ? formatUsdShort(w.usd) : ''}</span>
                <span className={styles.weekBar} aria-hidden="true" style={{ blockSize: `calc(9.5rem * ${max > 0 ? (w.usd / max).toFixed(4) : 0})` }} />
              </span>
            </td>
          ))}
        </tr>
        <tr>
          <th scope="row">{t('Week of', 'Неделя с')}</th>
          {weeks.map((w) => (
            <th key={w.start} scope="col">
              {name(w.start)}
            </th>
          ))}
        </tr>
        <tr>
          <th scope="row">{t('Accepted', 'Принято')}</th>
          {weeks.map((w) => (
            <td key={w.start}>{w.accepted || <span className={styles.muted}>0</span>}</td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

function Above({ above }: { readonly above: Insights['above'] }) {
  const { openDialog, board } = useKanban();
  const onBoard = new Set(board?.cards.map((c) => c.id));
  return (
    <ul className={styles.rows}>
      {above.slice(0, TOP + 1).map(({ card: c, usual, times: x }) => {
        const said = t(`${trackTitle(c.track)} usually costs ${formatUsd(usual)}`, `Обычная цена ${trackTitle(c.track)}: ${formatUsd(usual)}`);
        const name = c.title || c.id;
        return (
          <li key={c.id} className={styles.row} title={`${name}. ${said}`} data-kanban-costs-above={c.id}>
            {onBoard.has(c.id) ? (
              <button type="button" className={`${styles.rowName} ${styles.rowOpen}`} onClick={() => openDialog({ kind: 'edit', id: c.id })}>
                {name}
              </button>
            ) : (
              <span className={styles.rowName}>{name}</span>
            )}
            <span className={styles.rowTimes}>{t(`${times(x)} times`, `в ${times(x)} раза`)}</span>
            <span className={styles.rowValue}>{formatUsdShort(c.actual.api_usd)}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function CostsOverview({ report, agent }: { readonly report: EconomicsReport; readonly agent: AgentProfile | undefined }) {
  const i = useMemo(() => insightsOf(report, agent?.id ?? ''), [report, agent]);
  const { total } = report;
  if (totalTokens(total.tokens) === 0) {
    return (
      <CtbEmptyState
        icon="coins"
        title={t('No spend yet', 'Расхода пока нет')}
        description={t('"Count again" reads the sessions of Claude Code, Codex and opencode on this computer.', '"Пересчитать" прочитает сессии Claude Code, Codex и opencode на этом компьютере.')}
      />
    );
  }
  const sizes = report.tracks.filter((s) => s.priced >= MIN_HISTORY);
  return (
    <div className={styles.overview}>
      <dl className={styles.figures}>
        <Figure
          id="spent"
          title={t('Spent', 'Потрачено')}
          info={howSpent()}
          value={formatUsdShort(total.api_usd)}
          note={
            total.paid_usd <= 0
              ? t('at API prices, all of it by subscription', 'по цене API, всё по подписке')
              : total.lines.some((l) => l.billing === 'subscription')
                ? t(`at API prices; ${formatUsd(total.paid_usd)} of it in money, the rest by subscription`, `по цене API; деньгами ${formatUsd(total.paid_usd)}, остальное по подписке`)
                : t('at API prices, all of it in money', 'по цене API, всё деньгами')
          }
        />
        <Figure
          id="usual"
          title={t('An accepted task usually costs', 'Обычная цена принятой задачи')}
          info={howUsual()}
          value={i.usual === null ? '-' : formatUsd(i.usual)}
          note={i.usual === null ? t(`known after ${MIN_HISTORY} accepted cards with spend`, `станет известна после ${MIN_HISTORY} принятых карточек с расходом`) : sizes.map((s) => `${trackTitle(s.track)} ${formatUsd(s.median_api_usd)}`).join(', ')}
        />
        <Figure
          id="ahead"
          title={t('Ahead', 'Осталось сделать')}
          info={howAhead()}
          value={i.ahead.known === 0 ? '-' : formatUsdAbout(i.ahead.usd)}
          note={
            i.ahead.known === 0
              ? t('no forecast yet', 'прогноза пока нет')
              : `${i.ahead.known < i.ahead.open ? t(`${i.ahead.known} of ${cards(i.ahead.open)}`, `${i.ahead.known} из ${cards(i.ahead.open)}`) : cards(i.ahead.open)}, ${agent?.title.split(' · ').slice(0, 2).join(' ') ?? ''}`
          }
        />
      </dl>

      <Block id="fates" title={t('Where the money went', 'На что ушли деньги')}>
        <Parts
          total={total.api_usd}
          parts={i.fates.map((f) => ({ id: f.id, title: FATE[f.id].title(), usd: f.usd, value: formatUsd(f.usd), hint: `${formatUsdShort(f.usd)}, ${FATE[f.id].hint(f.cards)}` }))}
        />
      </Block>

      <div className={styles.columns}>
        <Block
          id="sections"
          title={t('By section', 'По разделам')}
          note={
            <>
              <span className={styles.swatch} data-part="accepted" aria-hidden="true" /> {t('spent', 'потрачено')} <span className={styles.swatch} data-part="ahead" aria-hidden="true" /> {t('ahead', 'впереди')}
            </>
          }
        >
          <Sections sections={i.sections} />
        </Block>
        <Block id="weeks" title={t('By week', 'По неделям')} info={t('A session counts in the week it ended in, a card in the week it was accepted in.', 'Сессия считается в той неделе, когда закончилась, карточка - когда её приняли.')}>
          {i.weeks.length ? <Weeks weeks={i.weeks} /> : <p className={styles.muted}>{t('No spend in the last twelve weeks', 'За последние двенадцать недель расхода нет')}</p>}
        </Block>
        <Block
          id="above"
          title={t('Dearer than usual', 'Дороже обычного')}
          info={t('At least twice the usual cost of an accepted card of the same size. A reason to look why, not a mistake.', 'Хотя бы вдвое дороже обычной принятой карточки того же размера. Повод посмотреть, почему, а не ошибка.')}
        >
          {i.above.length ? (
            <Above above={i.above} />
          ) : (
            <p className={styles.muted}>{i.usual === null ? t('Nothing to compare with yet', 'Пока не с чем сравнить') : t('Nothing stands out', 'Ничего не выделяется')}</p>
          )}
        </Block>
      </div>
    </div>
  );
}
