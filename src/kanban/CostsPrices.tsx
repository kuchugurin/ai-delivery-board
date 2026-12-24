// Prices, connected agents and billing rules, read only: they live in config/economics.json of the board.
import { CtbDialog, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData } from '../design-system';
import { billingTitle, harnessTitle } from '../domain/economics';
import type { EconomicsReport } from '../domain/economics';
import { t } from '../i18n';
import { modelTitle } from './EconomicsBlock';
import { formatDate } from './KanbanCard';
import styles from './Economics.module.css';

const agentColumns = (): CtbTableColumn[] => [
  { id: 'agent', label: t('Connected agent', 'Подключённый агент'), isRowHeader: true },
  { id: 'model', label: t('Model', 'Модель') },
  { id: 'billing', label: t('Billing', 'Оплата') },
  { id: 'price', label: t('Input · cache · output, $ per 1M', 'Вход · кэш · выход, $ за 1 млн'), align: 'end' },
];

export function CostsPrices({ report, isOpen: open, onClose }: { readonly report: EconomicsReport; readonly isOpen: boolean; readonly onClose: () => void }) {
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
        `Prices checked ${formatDate(config.checked)}. They are kept in config/economics.json of the board: edit it by hand. A new price counts from the day the board sees it, and what was spent before stays as it was.`,
        `Цены сверены ${formatDate(config.checked)}. Они лежат в config/economics.json доски: файл правят руками. Новая цена считает с того дня, когда доска её увидит, а прежний расход остаётся каким был.`,
      )}
    >
      <div className={styles.prices} data-kanban-prices-window="">
        <CtbTable ariaLabel={t('Connected agents and prices', 'Подключённые агенты и цены')} columns={agentColumns()} rows={rows} />
        <h3 className={styles.blockTitle}>{t('How a session is billed: the first matching rule', 'Как оплачена сессия: первое подходящее правило')}</h3>
        <ol className={styles.rules}>
          {config.billing_rules.map((r, i) => (
            <li key={i}>
              {[
                r.harness ? harnessTitle(r.harness) : t('any agent', 'любой агент'),
                r.model ? t(`model ${r.model}`, `модель ${r.model}`) : null,
                r.projects ? t(`projects ${r.projects.join(', ')}`, `проекты ${r.projects.join(', ')}`) : null,
                r.from ? t(`from ${formatDate(r.from)}`, `с ${formatDate(r.from)}`) : null,
                r.to ? t(`through ${formatDate(r.to)}`, `по ${formatDate(r.to)}`) : null,
                r.unsaid ? t('its price is written down in "My costs"', 'её цена вписана в "Моих расходах"') : null,
              ]
                .filter(Boolean)
                .join(', ')}{' '}
              → {r.billing === 'auto' ? t('as the log says (Codex: plan limits, opencode: recorded cost)', 'как говорит лог (Codex - лимиты плана, opencode - записанная стоимость)') : billingTitle(r.billing)}
            </li>
          ))}
        </ol>
      </div>
    </CtbDialog>
  );
}
