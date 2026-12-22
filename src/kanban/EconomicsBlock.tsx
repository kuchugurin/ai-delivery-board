// The Economics section of the card panel: two tables in the same grid as the card fields (Kanban.module.css, .grid).
//   - by agent: the agent with its model, and the billing; merged cells group the numbers under "Actual" (tokens, API
//     price, paid) and "Forecast" (tokens, API price). When the token forecast is the same for all agents, it is one cell;
//   - by token kind: how many, what share and what each kind cost at the model's price, with a total at the bottom.
// One number per cell; an empty group is not drawn; explanations are behind the "i" icon. The server does the arithmetic.

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { CtbFieldInfo } from '../design-system';
import { TRACKS } from '../domain/board';
import {
  BASIS_TITLES,
  MIN_HISTORY,
  TOKEN_KINDS,
  TOKEN_TITLES,
  billingTitle,
  formatTokens,
  formatUsd,
  harnessTitle,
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

function forecastBasis(data: CardEconomics): string {
  const bases = new Set(data.forecast.map((f) => f.basis));
  const tokens = formatTokens(data.estimate_tokens ?? 0);
  const track = trackOf(data);
  if (bases.has('manual')) return `${BASIS_TITLES.manual}: ${tokens} ${t('tokens', 'токенов')}.`;
  if (bases.has('all')) {
    return t(`median of all accepted cards: there are fewer than ${MIN_HISTORY} of size ${track}.`, `медиана всех принятых карточек: размера ${track} среди них меньше ${MIN_HISTORY}.`);
  }
  const own = bases.has('agent_track') ? t('; an agent with enough such tasks of its own uses those', '; у агента, у которого таких задач достаточно, — по ним') : '';
  return `${t(`median of accepted cards of size ${track}`, `медиана принятых карточек размера ${track}`)}${own}.`;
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

/** Agents with a forecast come first (in config order), so that their shared forecast cell has no gaps; then the others. */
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

export interface EconomicsBlockProps {
  readonly data: CardEconomics | null;
  readonly config: EconomicsConfig | null;
  readonly error: string | null;
}

export function EconomicsBlock({ data, config, error }: EconomicsBlockProps) {
  if (error === null && data === null) return null;
  const spent = data !== null && totalTokens(data.actual.tokens) > 0;
  const forecast = data !== null && data.forecast.length > 0;
  const how =
    t(
      'Actual comes from the agent logs: session tokens go to the card the agent touched next through the board API. ',
      'Факт — из логов агентов: токены сессии отходят карточке, которую агент тронул через API доски следующей. ',
    ) +
    (forecast && data ? `${t('Forecast:', 'Прогноз —')} ${forecastBasis(data)} ` : '') +
    t(
      'Amounts are at API prices; a subscription does not pay per token, so its number is for comparison.',
      'Суммы — по цене API; у подписки за токены не платим, её цифра — для сравнения.',
    );
  return (
    <section className={kanban.viewSection} aria-label={t('Economics', 'Экономика')} data-kanban-economics={data?.id}>
      <h3 className={kanban.recordHead}>
        <span className={kanban.recordHeadMain}>{t('Economics', 'Экономика')}</span> <CtbFieldInfo label={t('How it is counted', 'Как считается')} meaning={how} />
      </h3>
      {error ? (
        <p className={styles.error}>{error}</p>
      ) : data === null ? null : !spent && !forecast ? (
        <p className={kanban.panelNote}>
          {t(
            'No spend in the agent logs and no forecast: there are no accepted cards with spend and no estimate.',
            'Расхода по логам агентов нет, прогноза тоже: нет принятых карточек с расходом и нет оценки.',
          )}
        </p>
      ) : (
        <>
          <AgentsTable data={data} config={config} />
          {spent ? <KindsTable data={data} config={config} /> : null}
        </>
      )}
    </section>
  );
}

function AgentsTable({ data, config }: { readonly data: CardEconomics; readonly config: EconomicsConfig | null }) {
  const spent = totalTokens(data.actual.tokens) > 0;
  const paid = data.actual.paid_usd > 0;
  const forecast = data.forecast.length > 0;
  const forecastTokens = data.forecast.map((f) => totalTokens(f.tokens));
  const same = forecast && forecastTokens.every((n) => n === forecastTokens[0]);
  const manual = data.forecast.some((f) => f.basis === 'manual');
  const rows = agentRows(data, config);
  const forecastRows = rows.filter((r) => r.forecast).length;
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
              <th scope="colgroup" colSpan={2} className={kanban.gridGroup}>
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
                  {t('API price', 'По API')}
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
                  {t('Tokens', 'Токенов')}
                </th>
                <th scope="col" className={kanban.gridNum}>
                  {t('API price', 'По API')}
                </th>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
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
                  {/* One token forecast for all is one cell over the rows of the agents with a forecast (they come first). */}
                  {same && forecastRows > 0 ? (
                    i === 0 ? (
                      <td className={kanban.gridNum} rowSpan={forecastRows} data-merged="">
                        {formatTokens(forecastTokens[0])}
                      </td>
                    ) : i >= forecastRows ? (
                      <Num />
                    ) : null
                  ) : (
                    <Num>{r.forecast ? formatTokens(totalTokens(r.forecast.tokens)) : null}</Num>
                  )}
                  <Num>{r.forecast ? usd(r.forecast.api_usd) : null}</Num>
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
              {forecast ? <td colSpan={2} /> : null}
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
              {t('API price', 'По API')}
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
