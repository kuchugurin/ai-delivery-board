// Who spends, on what, and what the open work would cost with another agent. The choice made here counts in the other views too.
import { useMemo, useState } from 'react';
import { CtbButton, CtbIcon } from '../design-system';
import { formatTokens, formatUsd, formatUsdAbout, formatUsdShort, totalTokens } from '../domain/economics';
import type { AgentProfile, EconomicsReport } from '../domain/economics';
import { insightsOf } from '../domain/insights';
import { t } from '../i18n';
import { Bar, Block, Parts } from './CostsParts';
import { CostsPrices } from './CostsPrices';
import { lineTitle } from './EconomicsBlock';
import styles from './Economics.module.css';

export function CostsAgents({ report, agent, onPick }: { readonly report: EconomicsReport; readonly agent: AgentProfile | undefined; readonly onPick: (id: string) => void }) {
  const [prices, setPrices] = useState(false);
  const { kinds } = useMemo(() => insightsOf(report, ''), [report]);
  const agents = useMemo(() => report.config.agents.map((a) => ({ agent: a, ...insightsOf(report, a.id).ahead })), [report]);
  const lines = [...report.total.lines].sort((a, b) => (b.api_usd ?? 0) - (a.api_usd ?? 0) || totalTokens(b.tokens) - totalTokens(a.tokens));
  const most = Math.max(0, ...lines.map((l) => l.api_usd ?? 0));
  const dearest = Math.max(0, ...agents.map((a) => a.usd ?? 0));
  const noPrice = <span className={styles.muted}>{t('no price', 'нет цены')}</span>;
  const part = (id: string, title: string, usd: number) => ({ id, title, usd, value: formatUsd(usd), hint: formatUsdShort(usd) });
  return (
    <div className={styles.overview}>
      <Block
        id="kinds"
        title={t('What the tokens are paid for', 'За что платим')}
        info={t(
          'With every step the agent sends the whole talk again. A long talk is dear because of that and not because of the answers: a new talk for a new card costs less.',
          'На каждом шаге агент отправляет весь разговор заново. Долгий разговор дорог этим, а не ответами: новый разговор под новую карточку обходится дешевле.',
        )}
      >
        <Parts
          total={kinds.again + kinds.fresh + kinds.answers}
          parts={[
            part('answers', t('Answers and code', 'Ответы и код'), kinds.answers),
            part('fresh', t('New context', 'Новый контекст'), kinds.fresh),
            part('again', t('The same context read again', 'Повторное чтение того же контекста'), kinds.again),
          ]}
        />
      </Block>
      <div className={styles.columns} data-two="">
        <Block id="spent" title={t('Who spent', 'Кто потратил')}>
          <ul className={styles.agents}>
            {lines.map((l) => (
              <li key={`${l.harness}|${l.model}|${l.billing}`} className={styles.agent} title={`${formatTokens(totalTokens(l.tokens))} · ${t('sessions', 'сессий')}: ${l.sessions} · ${t('paid', 'оплачено')} ${formatUsd(l.paid_usd)}`}>
                <span className={styles.agentName}>{lineTitle(report.config, l)}</span>
                <Bar value={l.api_usd ?? 0} max={most} />
                <span className={styles.agentUsd}>{l.api_usd === null ? noPrice : formatUsd(l.api_usd)}</span>
              </li>
            ))}
          </ul>
        </Block>
        <Block
          id="ahead"
          title={t('The open work with each agent', 'Открытая работа у каждого агента')}
          info={t('The same open cards and the same tokens at the price of each agent. The chosen one counts in the overview.', 'Те же открытые карточки и те же токены по цене каждого агента. Выбранный считается в "Главном".')}
        >
          <ul className={styles.agents}>
            {agents.map(({ agent: a, usd, tokens, known }) => (
              <li key={a.id}>
                <button type="button" className={styles.agent} aria-pressed={a.id === agent?.id} title={formatTokens(tokens)} onClick={() => onPick(a.id)} data-kanban-costs-agent={a.id}>
                  <span className={styles.agentName}>{a.title}</span>
                  <Bar value={usd ?? 0} max={dearest} />
                  <span className={styles.agentUsd}>{usd === null ? noPrice : known === 0 ? '' : formatUsdAbout(usd)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Block>
      </div>
      <div>
        <CtbButton variant="secondary" size="sm" onPress={() => setPrices(true)} data-kanban-prices="">
          <CtbIcon name="receipt" size="sm" />
          {t('Prices and billing', 'Цены и оплата')}
        </CtbButton>
      </div>
      <CostsPrices report={report} isOpen={prices} onClose={() => setPrices(false)} />
    </div>
  );
}
