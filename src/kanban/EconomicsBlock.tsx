// The Economics section of the card panel: tables in the same grid as the card fields (Kanban.module.css, .grid).
//   - forecast and actual: what the card was expected to cost when its work started, and what it has cost;
//   - by agent: the agent with its model, and the billing; merged cells group the numbers under "Actual" (tokens, API
//     price, paid) and "Forecast" (about how much, and what is usual). Once the work has started there is a forecast to
//     compare with, so the columns of the agents give way to the first table, unless the estimate was changed since;
//   - by token kind: how many, what share and what each kind cost at the model's price, with a total at the bottom.
// One number per cell; an empty group is not drawn; explanations are behind the "i" icon. The server does the arithmetic.

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { CtbFieldInfo } from '../design-system';
import { isOpen } from '../domain/insights';
import { TRACKS, stamp } from '../domain/board';
import type { SavedForecast } from '../domain/board';
import {
  BASIS_TITLES,
  MIN_HISTORY,
  TOKEN_KINDS,
  TOKEN_TITLES,
  againstSaved,
  billingTitle,
  formatTokens,
  formatUsd,
  formatUsdAbout,
  formatUsdRange,
  harnessTitle,
  isAccepted,
  totalTokens,
} from '../domain/economics';
import type { AgentForecast, Billing, CardEconomics, EconomicsConfig, HarnessId, Spend, SpendLine, TokenKind } from '../domain/economics';
import { locale, t } from '../i18n';
import styles from './Economics.module.css';
import kanban from './Kanban.module.css';

export const modelTitle = (config: EconomicsConfig | null, model: string) => config?.models[model]?.title ?? model;

/** The model without the word the agent has already said: for Claude Code it is "Opus 5.5", not "Claude Opus 5.5". */
function shortModel(config: EconomicsConfig | null, harness: HarnessId, model: string): string {
  const title = modelTitle(config, model);
  const brand = harnessTitle(harness).split(' ')[0];
  return title.startsWith(`${brand} `) ? title.slice(brand.length + 1) : title;
}

/** "$12.40 at API prices · paid $0.00": the money in one phrase. */
export function moneyPhrase(s: Pick<Spend, 'api_usd' | 'paid_usd' | 'unpriced'>): string {
  return `${formatUsd(s.api_usd)} ${t('at API prices', 'по цене API')}${s.unpriced ? t(' (some have no price)', ' (не всё в прайсе)') : ''} · ${t('paid', 'оплачено')} ${formatUsd(s.paid_usd)}`;
}

export function lineTitle(config: EconomicsConfig | null, l: Pick<SpendLine, 'harness' | 'model' | 'billing'>): string {
  return `${harnessTitle(l.harness)} · ${modelTitle(config, l.model)} · ${billingTitle(l.billing)}`;
}

const trackOf = (data: CardEconomics) => TRACKS.find((x) => x.id === data.track)?.title ?? data.track;

/** The estimate was set or changed after the work had started: a second opinion next to the forecast that is kept. */
const newEstimate = (data: CardEconomics): boolean => data.forecast.some((f) => f.basis === 'manual') && !(data.saved?.basis === 'manual' && data.saved.tokens.about === data.estimate_tokens);

function savedBasis(s: SavedForecast): string {
  const when = t(`Written on ${stamp(s.at)}, when the card entered Build for the first time, and not changed since.`, `Записан ${stamp(s.at)}, когда карточка впервые вошла в Build, и с тех пор не меняется.`);
  const size = TRACKS.find((x) => x.id === s.track)?.title ?? s.track;
  const from =
    s.basis === 'manual'
      ? t('It is the estimate on the card.', 'Это оценка из карточки.')
      : t(`The median of accepted cards of size ${size}: ${s.cards}.`, `Медиана принятых карточек размера ${size}, их было ${s.cards}.`);
  return `${when} ${from}`;
}

function forecastBasis(data: CardEconomics): string {
  const bases = new Set(data.forecast.map((f) => f.basis));
  const tokens = formatTokens(data.estimate_tokens ?? 0);
  const track = trackOf(data);
  const volumes = new Set(data.forecast.map((f) => formatTokens(totalTokens(f.tokens))));
  const volume = volumes.size === 1 ? t(` That is about ${[...volumes][0]} tokens.`, ` Это около ${[...volumes][0]} токенов.`) : '';
  if (bases.has('manual')) return `${BASIS_TITLES.manual[0]?.toUpperCase()}${BASIS_TITLES.manual.slice(1)}: ${tokens} ${t('tokens', 'токенов')}.`;
  const own = bases.has('agent_track') ? t(' An agent with enough such tasks has a median of its own.', ' У агента, у которого таких задач достаточно, медиана своя.') : '';
  return `${t(`The median of accepted cards of size ${track}.`, `Медиана принятых карточек размера ${track}.`)}${own}${volume}`;
}

/** A table row is one agent: what it has already spent on the card and what the task will cost with it. */
interface AgentRow {
  readonly key: string;
  readonly harness: HarnessId;
  readonly model: string;
  readonly billing: Billing;
  fact?: SpendLine;
  forecast?: AgentForecast;
}

/** Agents with a forecast come first (in config order), then the others. */
function agentRows(data: CardEconomics, config: EconomicsConfig | null): AgentRow[] {
  const rows = new Map<string, AgentRow>();
  const key = (h: string, m: string, b: string) => `${h}|${m}|${b}`;
  for (const f of data.forecast) {
    const a = config?.agents.find((x) => x.id === f.agent);
    if (!a) continue;
    const k = key(a.harness, a.model, a.billing);
    rows.set(k, { key: k, harness: a.harness, model: a.model, billing: a.billing, forecast: f });
  }
  for (const l of data.actual.lines) {
    const k = key(l.harness, l.model, l.billing);
    const row = rows.get(k) ?? { key: k, harness: l.harness, model: l.model, billing: l.billing };
    row.fact = l;
    rows.set(k, row);
  }
  return [...rows.values()];
}

/** What a token kind cost, at the model price of each line (per million); `null` when a model has no price. */
function kindCost(lines: readonly SpendLine[], config: EconomicsConfig | null, kind: TokenKind): number | null {
  let sum = 0;
  for (const l of lines) {
    if (l.tokens[kind] === 0) continue;
    const price = config?.models[l.model];
    if (!price) return null;
    sum += (l.tokens[kind] * price[kind]) / 1_000_000;
  }
  return sum;
}

function share(part: number, whole: number): string {
  const p = (part / whole) * 100;
  return p > 0 && p < 0.1 ? t('<0.1%', '<0,1 %') : `${p.toLocaleString(locale(), { maximumFractionDigits: 1 })}${t('%', ' %')}`;
}

const keepParts = (text: string) =>
  text.split(' · ').map((part, i) => (
    <Fragment key={i}>
      {i ? ' · ' : null}
      <span className={kanban.gridKeep}>{part}</span>
    </Fragment>
  ));

const Num = ({ children }: { readonly children?: ReactNode }) => <td className={kanban.gridNum}>{children}</td>;
const usd = (v: number | null) => (v === null ? <span className={styles.muted}>{t('no price', 'нет цены')}</span> : formatUsd(v));

const about = (v: number | null) => (v === null ? usd(v) : formatUsdAbout(v));

export interface EconomicsBlockProps {
  readonly data: CardEconomics | null;
  readonly config: EconomicsConfig | null;
  readonly error: string | null;
}

export function EconomicsBlock({ data, config, error }: EconomicsBlockProps) {
  if (error === null && data === null) return null;
  const spent = data !== null && totalTokens(data.actual.tokens) > 0;
  const saved = data?.saved ?? null;
  // One card, one forecast to look at: the kept one, and before the work starts those of the agents.
  const choice = data !== null && data.forecast.length > 0 && (saved === null || newEstimate(data));
  // Work that is over, or was thrown away, waits for no forecast.
  const later = data !== null && isOpen(data) ? t(`It appears when ${MIN_HISTORY} cards of size ${trackOf(data)} with spend are accepted, or from an estimate on the card.`, `Появится, когда примут ${MIN_HISTORY} карточки размера ${trackOf(data)} с расходом, или по оценке в карточке.`) : null;
  const how = [
    {
      term: t('Actual', 'Факт'),
      text: t('Tokens from the agent logs. They go to the card the agent touched next on the board.', 'Токены из логов агентов. Они отходят карточке, которую агент тронул на доске следующей.'),
    },
    ...(saved ? [{ term: t('Forecast', 'Прогноз'), text: savedBasis(saved) }] : []),
    ...(choice && data ? [{ term: saved ? t('New estimate', 'Новая оценка') : t('Forecast', 'Прогноз'), text: forecastBasis(data) }] : []),
    ...(later !== null && !saved && !choice ? [{ term: t('Forecast', 'Прогноз'), text: later }] : []),
    ...((saved && saved.tokens.low !== null) || (choice && data?.forecast.some((f) => f.low_usd !== null))
      ? [{ term: t('Usually', 'Обычно'), text: t('The middle half of those cards: a quarter cost less, a quarter more.', 'Половина этих карточек, что посередине: четверть обошлась дешевле, четверть дороже.') }]
      : []),
    {
      term: t('Amounts', 'Суммы'),
      text: t('Tokens by their API price on the day of the work. By subscription it is an estimate of the work and not money: the money there is the price of the subscription.', 'Токены по цене API в день работы. По подписке это оценка работы, а не деньги: деньги там - цена подписки.'),
    },
  ];
  return (
    <section className={kanban.viewSection} aria-label={t('Economics', 'Экономика')} data-kanban-economics={data?.id}>
      <h3 className={kanban.recordHead}>
        <span className={kanban.recordHeadMain}>{t('Economics', 'Экономика')}</span> <CtbFieldInfo label={t('How it is counted', 'Как считается')} parts={how} placement="bottom start" />
      </h3>
      {error ? (
        <p className={styles.error}>{error}</p>
      ) : data === null ? null : !spent && !choice && !saved ? (
        <p className={kanban.panelNote}>
          {t('No spend in the agent logs.', 'Расхода по логам агентов нет.')}
          {later === null ? null : ` ${t('No forecast yet.', 'Прогноза пока нет.')} ${later}`}
        </p>
      ) : (
        <>
          {saved ? <SavedTable saved={saved} data={data} /> : null}
          {spent || choice ? <AgentsTable data={data} config={config} forecast={choice} /> : null}
          {spent ? <KindsTable data={data} config={config} /> : null}
        </>
      )}
    </section>
  );
}

const OUTCOME = {
  below: () => t('less than usual', 'дешевле обычного'),
  usual: () => t('as usual', 'как обычно'),
  above: () => t('more than usual', 'дороже обычного'),
};

/** What was expected when the work started, and what it has cost. In tokens when one of the two has no price. */
function SavedTable({ saved, data }: { readonly saved: SavedForecast; readonly data: CardEconomics }) {
  const money = saved.usd !== null && !data.actual.unpriced;
  const spent = totalTokens(data.actual.tokens);
  const range = saved.usd && money ? formatUsdRange(saved.usd.low, saved.usd.high) : saved.tokens.low !== null && saved.tokens.high !== null ? `${formatTokens(saved.tokens.low)} - ${formatTokens(saved.tokens.high)}` : null;
  const against = againstSaved(saved, data.actual);
  // Work that goes on may still catch up with the forecast, but it cannot come back under it.
  const outcome = against !== null && (against === 'above' || (data.place !== null && isAccepted(data.place))) ? against : null;
  return (
    <div className={kanban.gridScroll}>
      <table className={kanban.grid} data-kanban-forecast="">
        <caption>{t('Forecast and actual', 'Прогноз и факт')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('Forecast', 'Прогноз')}</th>
            {range ? <th scope="col">{t('Usually', 'Обычно')}</th> : null}
            {spent > 0 ? <th scope="col">{t('Spent', 'Потрачено')}</th> : null}
            {outcome ? <th scope="col">{t('Outcome', 'Итог')}</th> : null}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              {t('about', 'около')} {saved.usd && money ? formatUsdAbout(saved.usd.about) : formatTokens(saved.tokens.about)}
            </td>
            {range ? <td>{range}</td> : null}
            {spent > 0 ? <td>{money ? formatUsd(data.actual.api_usd) : formatTokens(spent)}</td> : null}
            {outcome ? <td>{outcome === 'above' ? <span className={styles.high}>{OUTCOME.above()}</span> : OUTCOME[outcome]()}</td> : null}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function AgentsTable({ data, config, forecast }: { readonly data: CardEconomics; readonly config: EconomicsConfig | null; readonly forecast: boolean }) {
  const spent = totalTokens(data.actual.tokens) > 0;
  const paid = data.actual.paid_usd > 0;
  const range = forecast && data.forecast.some((f) => f.low_usd !== null);
  const manual = data.forecast.some((f) => f.basis === 'manual');
  // Without the forecast a row of an agent that has spent nothing is empty.
  const rows = agentRows(data, config).filter((r) => forecast || r.fact);
  const factCols = 2 + (paid ? 1 : 0);
  return (
    <div className={kanban.gridScroll}>
      <table className={kanban.grid}>
        <caption>{t('By agent', 'По агентам')}</caption>
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>
              {t('Agent', 'Агент')}
            </th>
            <th scope="col" rowSpan={2}>
              {t('Billing', 'Оплата')}
            </th>
            {spent ? (
              <th scope="colgroup" colSpan={factCols} className={kanban.gridGroup}>
                {t('Actual', 'Факт')}
              </th>
            ) : null}
            {forecast ? (
              <th scope="colgroup" colSpan={range ? 2 : 1} className={kanban.gridGroup}>
                {t('Forecast', 'Прогноз')}{manual ? t(' · estimate', ' · оценка') : ''}
              </th>
            ) : null}
          </tr>
          <tr>
            {spent ? (
              <>
                <th scope="col" className={kanban.gridNum}>
                  {t('Tokens', 'Токенов')}
                </th>
                <th scope="col" className={kanban.gridNum}>
                  {t('Estimate', 'Расчёт')}
                </th>
                {paid ? (
                  <th scope="col" className={kanban.gridNum}>
                    {t('Paid', 'Оплачено')}
                  </th>
                ) : null}
              </>
            ) : null}
            {forecast ? (
              <>
                <th scope="col" className={kanban.gridNum}>
                  {t('About', 'Около')}
                </th>
                {range ? (
                  <th scope="col" className={kanban.gridNum}>
                    {t('Usually', 'Обычно')}
                  </th>
                ) : null}
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              {/* A narrow panel wraps the line only at " · ": "Claude Code" and "Opus 5.5" are not split. */}
              <th scope="row">
                {keepParts(`${harnessTitle(r.harness)} · ${shortModel(config, r.harness, r.model)}`)}
              </th>
              <td>{billingTitle(r.billing)}</td>
              {spent ? (
                <>
                  <Num>{r.fact ? formatTokens(totalTokens(r.fact.tokens)) : null}</Num>
                  <Num>{r.fact ? usd(r.fact.api_usd) : null}</Num>
                  {paid ? <Num>{r.fact ? formatUsd(r.fact.paid_usd) : null}</Num> : null}
                </>
              ) : null}
              {forecast ? (
                <>
                  <Num>{r.forecast ? about(r.forecast.api_usd) : null}</Num>
                  {range ? <Num>{r.forecast ? formatUsdRange(r.forecast.low_usd, r.forecast.high_usd) : null}</Num> : null}
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
        {spent && data.actual.lines.length > 1 ? (
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>
                {t('Actual total', 'Итого факт')}
              </th>
              <Num>{formatTokens(totalTokens(data.actual.tokens))}</Num>
              <Num>{formatUsd(data.actual.api_usd)}</Num>
              {paid ? <Num>{formatUsd(data.actual.paid_usd)}</Num> : null}
              {forecast ? <td colSpan={range ? 2 : 1} /> : null}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

function KindsTable({ data, config }: { readonly data: CardEconomics; readonly config: EconomicsConfig | null }) {
  const { tokens } = data.actual;
  const total = totalTokens(tokens);
  const costs = new Map(TOKEN_KINDS.map((k) => [k, kindCost(data.actual.lines, config, k)] as const));
  const priced = [...costs.values()].every((c) => c !== null);
  return (
    <div className={kanban.gridScroll}>
      <table className={kanban.grid}>
        <caption>
          {t('Tokens by kind', 'Токены по видам')} <span className={styles.muted}>{t('· sessions', '· сессий')} {data.actual.sessions}</span>
        </caption>
        <thead>
          <tr>
            <th scope="col">{t('Kind', 'Вид')}</th>
            <th scope="col" className={kanban.gridNum}>
              {t('Tokens', 'Токенов')}
            </th>
            <th scope="col" className={kanban.gridNum}>
              {t('Share', 'Доля')}
            </th>
            <th scope="col" className={kanban.gridNum}>
              {t('Estimate', 'Расчёт')}
            </th>
          </tr>
        </thead>
        <tbody>
          {TOKEN_KINDS.filter((k) => tokens[k] > 0).map((k) => (
            <tr key={k}>
              <th scope="row">{TOKEN_TITLES[k]}</th>
              <Num>{formatTokens(tokens[k])}</Num>
              <Num>{share(tokens[k], total)}</Num>
              <Num>{usd(costs.get(k) ?? null)}</Num>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t('Total', 'Всего')}</th>
            <Num>{formatTokens(total)}</Num>
            <Num>{t('100%', '100 %')}</Num>
            <Num>{formatUsd(priced ? [...costs.values()].reduce<number>((s, c) => s + (c ?? 0), 0) : data.actual.api_usd)}</Num>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
