// The Costs tab, on one screen: on the left what the work has cost, on the right what the open cards will cost. Both halves
// are built the same way, from the answer to the details: one large sum, who it goes to, which cards. Only the lists of
// cards scroll. Actual numbers come from the project's usage ledger (board/usage.json), collected from the agent logs with
// the button here; prices and billing come from the board's config/economics.json and open in a window of their own.

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbDialog, CtbEmptyState, CtbFieldInfo, CtbIcon, CtbLoadingState, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData, CtbTableSort } from '../design-system';
import { ACCEPTED_STAGES, STAGE_IDS, placeTitle } from '../domain/board';
import type { Place, StageId } from '../domain/board';
import { BASIS_TITLES, MIN_HISTORY, billingTitle, formatTokens, formatUsd, harnessTitle, remainingOf, totalTokens } from '../domain/economics';
import type { AgentProfile, CardEconomics, EconomicsReport } from '../domain/economics';
import { t, word } from '../i18n';
import { lineTitle, modelTitle, moneyPhrase } from './EconomicsBlock';
import { formatDate, trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { finds } from './view';
import styles from './Economics.module.css';

const isOpen = (c: CardEconomics) => c.place !== null && c.place !== 'archive' && c.place !== 'trash' && !ACCEPTED_STAGES.includes(c.place as StageId);
/** Open cards from the closest to hand-over (Verify) to Inbox. */
const closeness = (c: CardEconomics) => STAGE_IDS.length - STAGE_IDS.indexOf(c.place as StageId);
const when = (iso: string) => (iso ? `${formatDate(iso.slice(0, 10))} ${iso.slice(11, 16)}` : '—');
const forecastOf = (c: CardEconomics, agent: string) => c.forecast.find((f) => f.agent === agent);
const cardsWord = (n: number) => word(n, ['card', 'cards'], ['карточка', 'карточки', 'карточек']);

export function KanbanEconomics() {
  const { economics, economicsError, collecting, collectUsage } = useKanban();
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [prices, setPrices] = useState(false);

  const collect = async () => {
    setSaid(null);
    const r = await collectUsage();
    setFailed(r.ok ? null : r.message);
    if (r.collected) {
      const c = r.collected;
      const read = c.sources
        .map((s) => `${harnessTitle(s.harness)}: ${t(`sessions ${s.sessions}, newly read ${s.read}`, `сессий ${s.sessions}, прочитано заново ${s.read}`)}`)
        .join('; ');
      const written = c.tenants.filter((x) => x.written).map((x) => x.name);
      const took = (c.took_ms / 1000).toFixed(1);
      const names = written.join(', ');
      setSaid(
        t(
          `Collected in ${took} s. ${read}. ${written.length ? `Ledgers updated: ${names}.` : 'Nothing new.'}`,
          `Собрано за ${took} с. ${read}. ${written.length ? `Журналы обновлены: ${names}.` : 'Нового нет.'}`,
        ),
      );
    }
  };

  if (economics === null) {
    return (
      <div className={styles.page}>
        {economicsError ? <p className={styles.error}>{economicsError}</p> : <CtbLoadingState label={t('Counting the spend…', 'Считаю расход…')} />}
      </div>
    );
  }
  return (
    <div className={styles.page} data-kanban-economics-tab="">
      <div className={styles.bar}>
        <CtbButton variant="secondary" size="sm" isLoading={collecting} onPress={() => void collect()} data-kanban-collect="">
          <CtbIcon name="download" size="sm" />
          {t('Collect usage from agent logs', 'Собрать расход из логов агентов')}
        </CtbButton>
        <span className={styles.barNote}>
          {said ?? (
            <>
              {t('Updated', 'Обновлено')} {when(economics.ledger_updated_at)}
            </>
          )}
        </span>
        <CtbButton variant="quiet" size="sm" className={styles.barEnd} onPress={() => setPrices(true)} data-kanban-prices="">
          <CtbIcon name="receipt" size="sm" />
          {t('Prices and billing', 'Цены и оплата')}
        </CtbButton>
      </div>
      {failed ? <p className={styles.error}>{failed}</p> : null}
      {economicsError ? <p className={styles.error}>{economicsError}</p> : null}
      <div className={styles.halves}>
        <Spent report={economics} />
        <Ahead report={economics} />
      </div>
      <Prices report={economics} isOpen={prices} onClose={() => setPrices(false)} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- parts of a half

interface HalfProps {
  readonly id: string;
  readonly title: string;
  readonly info: string;
  readonly sum: string;
  readonly sumNote: ReactNode;
  readonly facts: ReadonlyArray<{ readonly value: string; readonly label: string; readonly title?: string }>;
  readonly children: ReactNode;
}

function Half({ id, title, info, sum, sumNote, facts, children }: HalfProps) {
  return (
    <section className={styles.half} aria-label={title} data-kanban-costs={id}>
      <div className={styles.answer}>
        <h2 className={styles.head}>
          {title} <CtbFieldInfo label={title} meaning={info} />
        </h2>
        <p className={styles.sum}>
          <span className={styles.sumValue} data-kanban-costs-sum="">
            {sum}
          </span>
          <span className={styles.sumNote}>{sumNote}</span>
        </p>
        <dl className={styles.facts}>
          {facts.map((f) => (
            <div key={f.label} title={f.title}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {children}
    </section>
  );
}

/** A length next to its number: the eye compares lengths faster than digits. */
function Bar({ value, max }: { readonly value: number; readonly max: number }) {
  return (
    <span className={styles.track} aria-hidden="true">
      <span className={styles.length} style={{ inlineSize: max > 0 ? `${(value / max) * 100}%` : 0 }} data-some={value > 0 ? '' : undefined} />
    </span>
  );
}

interface CardLine {
  readonly card: CardEconomics;
  readonly tokens: number;
  readonly usd: number | null;
  /** Part of the tokens has no price, so the sum is larger than it says. */
  readonly atLeast?: boolean;
  readonly title: string;
}

const lineColumns = (): CtbTableColumn[] => [
  { id: 'number', label: 'ID', width: '72px' },
  { id: 'title', label: t('Card', 'Карточка'), isRowHeader: true, width: 'minmax(0, 1fr)' },
  { id: 'place', label: t('Where', 'Где'), width: '84px' },
  { id: 'track', label: t('Size', 'Размер'), width: '72px' },
  { id: 'tokens', label: t('Tokens', 'Токенов'), width: '104px', align: 'end', allowsSorting: true },
  { id: 'usd', label: t('API price', 'По цене API'), width: '180px', align: 'end', allowsSorting: true },
];

function CardLines({ label, lines: all, empty }: { readonly label: string; readonly lines: readonly CardLine[]; readonly empty: ReactNode }) {
  const { openDialog, board, filter } = useKanban();
  const [sort, setSort] = useState<CtbTableSort | undefined>(undefined);
  const found = board === null ? () => true : finds(board, filter.query);
  const lines = all.filter((l) => found(l.card.id));
  const max = Math.max(0, ...lines.map((l) => l.usd ?? 0));
  const value = (l: CardLine) => (sort?.column === 'tokens' ? l.tokens : (l.usd ?? -1));
  const shown = sort ? [...lines].sort((a, b) => (value(a) - value(b)) * (sort.direction === 'ascending' ? 1 : -1)) : lines;
  const rows: CtbTableRowData[] = shown.map(({ card: c, tokens, usd, atLeast, title }) => ({
    id: c.id,
    number: <span className={styles.mono}>{c.id}</span>,
    title: c.title ? <span title={c.title}>{c.title}</span> : <span className={styles.muted}>{t('not on the board', 'карточки на доске нет')}</span>,
    place: c.place === null ? <span className={styles.muted}>{t('deleted', 'удалена')}</span> : placeTitle(c.place as Place),
    track: trackTitle(c.track),
    tokens: <span className={styles.num}>{formatTokens(tokens)}</span>,
    usd: (
      <span className={styles.measure} title={title}>
        <Bar value={usd ?? 0} max={max} />
        <span className={styles.measureValue}>{usd === null ? <span className={styles.muted}>{t('no price', 'нет цены')}</span> : `${atLeast ? '≥ ' : ''}${formatUsd(usd)}`}</span>
      </span>
    ),
  }));
  return (
    <CtbTable
      ariaLabel={label}
      className={styles.lines}
      columns={lineColumns()}
      rows={rows}
      sortDescriptor={sort}
      onSortChange={setSort}
      bodyScroll
      fitWidth
      selectionMode="single"
      selectedKeys={new Set()}
      onSelectionChange={(keys) => {
        const [id] = keys === 'all' ? [] : [...keys];
        if (id !== undefined && board?.cards.some((c) => c.id === id)) openDialog({ kind: 'edit', id });
      }}
      rowAttributes={(r) => ({ 'data-kanban-economics-row': r.id })}
      emptyContent={
        all.length > 0 ? <CtbEmptyState icon="search" title={t('Nothing found', 'Ничего не найдено')} description={t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')} /> : empty
      }
    />
  );
}

// ---------------------------------------------------------------------------------------------- what it has cost

const howSpent = () =>
  t(
    'Session tokens go to the card the agent touched next through the board API (took into work, edited, handed over); the tail of a ' +
      'session goes to the last card touched. "Outside cards" are sessions in the project folder where the agent touched no card. ' +
      'A subscription does not pay per token: its number is the price of the same usage through the API, for comparison.',
    'Токены сессии отходят карточке, которую агент тронул через API доски следующей (взял в работу, правил, сдал); хвост сессии — последней ' +
      'тронутой. «Мимо карточек» — сессии в папке проекта, где агент не тронул ни одной карточки. Подписка за токены не платит: её цифра — ' +
      'цена того же расхода по API, для сравнения.',
  );

function Spent({ report }: { readonly report: EconomicsReport }) {
  const { total, unattributed: outside } = report;
  const spentCards = useMemo(() => report.cards.filter((c) => totalTokens(c.actual.tokens) > 0).sort((a, b) => b.actual.api_usd - a.actual.api_usd), [report]);
  const lines = [...total.lines].sort((a, b) => (b.api_usd ?? 0) - (a.api_usd ?? 0) || totalTokens(b.tokens) - totalTokens(a.tokens));
  const max = Math.max(0, ...lines.map((l) => l.api_usd ?? 0));
  const share = total.api_usd > 0 ? Math.round((outside.api_usd / total.api_usd) * 100) : 0;
  return (
    <Half
      id="spent"
      title={t('Spent', 'Потрачено')}
      info={howSpent()}
      sum={formatUsd(total.api_usd)}
      sumNote={`${t('at API prices', 'по цене API')}${total.unpriced ? t(', some models have no price', ', не у всех моделей есть цена') : ''}`}
      facts={[
        { value: formatUsd(total.paid_usd), label: t('paid in money', 'оплачено деньгами') },
        { value: formatTokens(totalTokens(total.tokens)), label: t('tokens', 'токенов') },
        { value: String(total.sessions), label: word(total.sessions, ['session', 'sessions'], ['сессия', 'сессии', 'сессий']) },
        { value: `${share}%`, label: t('outside cards', 'мимо карточек'), title: `${formatUsd(outside.api_usd)} · ${formatTokens(totalTokens(outside.tokens))}` },
      ]}
    >
      <ul className={styles.agents} aria-label={t('By agent and model', 'По агентам и моделям')}>
        {lines.map((l) => (
          <li key={`${l.harness}|${l.model}|${l.billing}`} className={styles.agent} title={`${lineTitle(report.config, l)} · ${t('sessions', 'сессий')}: ${l.sessions} · ${t('paid', 'оплачено')} ${formatUsd(l.paid_usd)}`}>
            <span className={styles.agentName}>{lineTitle(report.config, l)}</span>
            <span className={styles.agentTokens}>{formatTokens(totalTokens(l.tokens))}</span>
            <Bar value={l.api_usd ?? 0} max={max} />
            <span className={styles.agentUsd}>{l.api_usd === null ? <span className={styles.muted}>{t('no price', 'нет цены')}</span> : formatUsd(l.api_usd)}</span>
          </li>
        ))}
      </ul>
      <CardLines
        label={t('Cards with spend', 'Карточки с расходом')}
        lines={spentCards.map((card) => ({
          card,
          tokens: totalTokens(card.actual.tokens),
          // A model without a price is not free work.
          usd: card.actual.unpriced && card.actual.api_usd === 0 ? null : card.actual.api_usd,
          atLeast: card.actual.unpriced,
          title: moneyPhrase(card.actual),
        }))}
        empty={
          <CtbEmptyState
            icon="coins"
            title={t('No spend yet', 'Расхода пока нет')}
            description={t('The button above reads the sessions of Claude Code, Codex and opencode on this computer.', 'Кнопка наверху прочитает сессии Claude Code, Codex и opencode на этом компьютере.')}
          />
        }
      />
    </Half>
  );
}

// ---------------------------------------------------------------------------------------------- what it will cost

const howAhead = () =>
  t(
    'The forecast of a card is its own estimate, and without one the median of accepted cards of the same size; what the card has ' +
      'already spent is taken off. The sum adds up the open cards, from Inbox to Verify, as if the chosen agent finished all of them. ' +
      'Press another agent to compare.',
    'Прогноз карточки — это оценка в ней самой, а без неё медиана принятых карточек того же размера; уже потраченное вычтено. Сумма ' +
      'складывает открытые карточки, от Inbox до Verify, как если бы все их закончил выбранный агент. Нажмите на другого агента, чтобы сравнить.',
  );

function Ahead({ report }: { readonly report: EconomicsReport }) {
  const open = useMemo(() => report.cards.filter(isOpen), [report]);
  const agents = useMemo(() => {
    const cost = (a: AgentProfile) => {
      const left = open.flatMap((c) => {
        const f = forecastOf(c, a.id);
        return f ? [remainingOf(c, f)] : [];
      });
      const priced = report.config.models[a.model] !== undefined;
      return { agent: a, tokens: left.reduce((s, x) => s + x.tokens, 0), usd: priced ? left.reduce((s, x) => s + (x.api_usd ?? 0), 0) : null };
    };
    return report.config.agents.map(cost);
  }, [open, report]);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = agents.find((a) => a.agent.id === picked) ?? agents[0];
  const max = Math.max(0, ...agents.map((a) => a.usd ?? 0));
  const known = chosen ? open.filter((c) => forecastOf(c, chosen.agent.id) !== undefined) : [];
  // With fewer cards the forecast does not use the median of the track, so it would only confuse here.
  const usual = report.tracks.filter((s) => s.cards >= MIN_HISTORY);
  const lines = chosen
    ? known
        .flatMap((card) => {
          const f = forecastOf(card, chosen.agent.id);
          if (f === undefined) return [];
          const left = remainingOf(card, f);
          const basis = `${BASIS_TITLES[f.basis]}${f.history ? t(`, cards: ${f.history}`, `, карточек: ${f.history}`) : ''}`;
          const spent = totalTokens(card.actual.tokens) > 0 ? t(`; already spent ${formatUsd(card.actual.api_usd)}`, `; уже потрачено ${formatUsd(card.actual.api_usd)}`) : '';
          return [{ card, tokens: left.tokens, usd: left.api_usd, title: basis + spent }];
        })
        .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || closeness(a.card) - closeness(b.card))
    : [];
  return (
    <Half
      id="ahead"
      title={t('Ahead', 'Впереди')}
      info={howAhead()}
      sum={known.length === 0 ? '—' : formatUsd(chosen?.usd ?? null)}
      sumNote={
        known.length === 0 || chosen === undefined
          ? t('no forecast yet', 'прогноза пока нет')
          : `${known.length < open.length ? t(`for ${known.length} of ${open.length} open cards, the rest have no forecast; with`, `за ${known.length} из ${open.length} открытых карточек, у остальных прогноза нет; агент`) : t('for open cards with', 'за открытые карточки, агент')} ${chosen.agent.title}${chosen.agent.billing === 'subscription' ? t(', at API prices', ', по цене API') : ''}`
      }
      facts={[
        { value: String(open.length), label: t(`open ${cardsWord(open.length)}`, word(open.length, ['', ''], ['открытая карточка', 'открытые карточки', 'открытых карточек'])) },
        ...(known.length > 0 ? [{ value: formatTokens(chosen?.tokens ?? 0), label: t('tokens', 'токенов') }] : []),
        ...usual.map((s) => ({
          value: formatUsd(s.median_api_usd),
          label: t(`usual ${trackTitle(s.track)}`, `обычная ${trackTitle(s.track)}`),
          title: t(`Median of accepted cards with spend: ${s.cards}`, `Медиана принятых карточек с расходом: ${s.cards}`),
        })),
      ]}
    >
      <ul className={styles.agents} aria-label={t('The same cards with each agent', 'Те же карточки у каждого агента')}>
        {agents.map((a) => (
          <li key={a.agent.id}>
            <button type="button" className={styles.agent} aria-pressed={a.agent.id === chosen?.agent.id} onClick={() => setPicked(a.agent.id)} data-kanban-costs-agent={a.agent.id}>
              <span className={styles.agentName}>{a.agent.title}</span>
              <span className={styles.agentTokens}>{a.tokens > 0 ? formatTokens(a.tokens) : ''}</span>
              <Bar value={a.usd ?? 0} max={max} />
              <span className={styles.agentUsd}>{a.usd === null ? <span className={styles.muted}>{t('no price', 'нет цены')}</span> : known.length === 0 ? <span className={styles.muted}>—</span> : formatUsd(a.usd)}</span>
            </button>
          </li>
        ))}
      </ul>
      <CardLines
        label={t('Forecast of open cards', 'Прогноз открытых карточек')}
        lines={lines}
        empty={
          <CtbEmptyState
            icon="coins"
            title={t('No forecast yet', 'Прогноза пока нет')}
            description={t(
              'It appears once the project has accepted cards with spend, or from the estimate on a card.',
              'Появится, когда у проекта будут принятые карточки с расходом, или по оценке в карточке.',
            )}
          />
        }
      />
    </Half>
  );
}

// ---------------------------------------------------------------------------------------------- prices and billing

const agentColumns = (): CtbTableColumn[] => [
  { id: 'agent', label: t('Connected agent', 'Подключённый агент'), isRowHeader: true },
  { id: 'model', label: t('Model', 'Модель') },
  { id: 'billing', label: t('Billing', 'Оплата') },
  { id: 'price', label: t('Input · cache · output, $ per 1M', 'Вход · кэш · выход, $ за 1 млн'), align: 'end' },
];

function Prices({ report, isOpen: open, onClose }: { readonly report: EconomicsReport; readonly isOpen: boolean; readonly onClose: () => void }) {
  const { config } = report;
  const rows: CtbTableRowData[] = config.agents.map((a) => {
    const p = config.models[a.model];
    return {
      id: a.id,
      agent: a.title,
      model: modelTitle(config, a.model),
      billing: billingTitle(a.billing),
      price: (
        <span className={styles.num} title={p?.source}>
          {p ? `${p.input} · ${p.cache_read} · ${p.output}` : <span className={styles.muted}>{t('not in the price list', 'нет в прайсе')}</span>}
        </span>
      ),
    };
  });
  return (
    <CtbDialog
      isOpen={open}
      onOpenChange={(next) => (next ? undefined : onClose())}
      size="wide"
      title={t('Prices and billing', 'Цены и оплата')}
      description={t(
        `Prices checked ${formatDate(config.checked)}. They are kept in config/economics.json of the board: edit it by hand, the board reads it on every request.`,
        `Цены сверены ${formatDate(config.checked)}. Они лежат в config/economics.json доски: файл правят руками, доска читает его на каждый запрос.`,
      )}
    >
      <div className={styles.prices} data-kanban-prices-window="">
        <CtbTable ariaLabel={t('Connected agents and prices', 'Подключённые агенты и цены')} columns={agentColumns()} rows={rows} />
        <h3 className={styles.head}>{t('How a session is billed: the first matching rule', 'Как оплачена сессия: первое подходящее правило')}</h3>
        <ol className={styles.rules}>
          {config.billing_rules.map((r, i) => (
            <li key={i}>
              {[
                r.harness ? harnessTitle(r.harness) : t('any agent', 'любой агент'),
                r.model ? t(`model ${r.model}`, `модель ${r.model}`) : null,
                r.projects ? t(`projects ${r.projects.join(', ')}`, `проекты ${r.projects.join(', ')}`) : null,
                r.from ? t(`from ${formatDate(r.from)}`, `с ${formatDate(r.from)}`) : null,
                r.to ? t(`through ${formatDate(r.to)}`, `по ${formatDate(r.to)}`) : null,
              ]
                .filter(Boolean)
                .join(', ')}{' '}
              → {r.billing === 'auto' ? t('as the log says (Codex: plan limits, opencode: recorded cost)', 'как говорит лог (Codex — лимиты плана, opencode — записанная стоимость)') : billingTitle(r.billing)}
            </li>
          ))}
        </ol>
      </div>
    </CtbDialog>
  );
}
