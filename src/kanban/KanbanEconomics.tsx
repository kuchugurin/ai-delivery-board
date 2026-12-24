// The Costs tab: a sheet of tiles that answers the questions, and two lists behind it: the cards one by one, and what was done twice and why.
// The numbers come from the usage ledger (board/usage.json), collected from the agent logs with the button here. A board on a server gets them from
// the computers where the agents work (server/usage/send.ts).
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton, CtbLoadingState, CtbRadioGroup } from '../design-system';
import { harnessTitle } from '../domain/economics';
import type { CollectReport } from '../api/client';
import { count, t } from '../i18n';
import { CanvasWorkspace } from '../workspace/CanvasWorkspace';
import { useSheet } from './CostsCanvas';
import { CostsCards } from './CostsCards';
import { COSTS_SHEET, CostsOverview } from './CostsOverview';
import { CostsPrices } from './CostsPrices';
import { CostsReturns } from './CostsReturns';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import styles from './Economics.module.css';

type View = 'overview' | 'cards' | 'returns';
const DAY_MS = 24 * 60 * 60 * 1000;

function whatWasRead(c: CollectReport): string {
  const read = c.sources
    .map((s) => `${harnessTitle(s.harness)}: ${t(`sessions ${s.sessions}, newly read ${s.read}`, `сессий ${s.sessions}, прочитано заново ${s.read}`)}`)
    .join('; ');
  const names = c.tenants.filter((x) => x.written).map((x) => x.name).join(', ');
  return t(`${read}. ${names ? `Updated: ${names}.` : 'Nothing new.'}`, `${read}. ${names ? `Обновлены: ${names}.` : 'Нового нет.'}`);
}

/** How old the numbers are. Older than a day is worth a look: the work since then is not in them. */
function Age({ at }: { readonly at: string }) {
  if (at === '') return <>{t('Not collected yet', 'Ещё не собиралось')}</>;
  const days = Math.floor((Date.now() - Date.parse(at)) / DAY_MS);
  const long = count(days, ['day', 'days'], ['день', 'дня', 'дней']);
  return (
    <>
      {t('Counted on', 'Посчитано')} {formatDate(at.slice(0, 10))}
      {days > 0 ? <span className={styles.old}>, {t(`${long} ago`, `${long} назад`)}</span> : null}
    </>
  );
}

export function KanbanEconomics() {
  const { economics, economicsError, collecting, collectUsage, can } = useKanban();
  const [view, setView] = useState<View>('overview');
  const [picked, setPicked] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [prices, setPrices] = useState(false);
  // One layout for all the projects: what stands where is a habit of the eye.
  const sheet = useSheet('costs', COSTS_SHEET);

  const collect = async () => {
    setSaid(null);
    const r = await collectUsage();
    setFailed(r.ok ? null : r.message);
    if (r.collected) setSaid(whatWasRead(r.collected));
  };

  if (economics === null) {
    return (
      <div className={styles.page}>
        {economicsError ? <p className={styles.error}>{economicsError}</p> : <CtbLoadingState label={t('Counting the spend…', 'Считаю расход…')} />}
      </div>
    );
  }
  // The agent the open work is counted for is one for all the views.
  const agent = economics.config.agents.find((a) => a.id === picked) ?? economics.config.agents[0];
  return (
    <CanvasWorkspace label={t('Costs', 'Экономика')}>
      <div className={styles.page} data-kanban-economics-tab={view}>
        <div className={styles.bar}>
          <CtbRadioGroup
            label={t('What to show', 'Что показать')}
            labelHidden
            variant="segmented"
            orientation="horizontal"
            items={[
              { value: 'overview', label: t('Overview', 'Главное') },
              { value: 'cards', label: t('Cards', 'Карточки') },
              { value: 'returns', label: t('Returns', 'Возвраты') },
            ]}
            value={view}
            onChange={(v) => setView(v as View)}
          />
          <span className={styles.barNote} role="status">
            {said ?? <Age at={economics.ledger_updated_at} />}
          </span>
          {can.folder ? (
            <CtbButton variant="secondary" size="sm" isLoading={collecting} onPress={() => void collect()} data-kanban-collect="">
              <CtbIcon name="download" size="sm" />
              {t('Count again', 'Пересчитать')}
            </CtbButton>
          ) : null}
          {can.folder ? (
            <CtbButton variant="secondary" size="sm" onPress={() => setPrices(true)} data-kanban-prices="">
              <CtbIcon name="receipt" size="sm" />
              {t('Prices and billing', 'Цены и оплата')}
            </CtbButton>
          ) : null}
          {view === 'overview' && sheet.own ? <CtbIconButton icon="reset" label={t('Put the tiles back as they were', 'Вернуть плитки как были')} onPress={sheet.reset} /> : null}
        </div>
        {failed ? <p className={styles.error}>{failed}</p> : null}
        {economicsError ? <p className={styles.error}>{economicsError}</p> : null}
        <div className={styles.view}>
          {view === 'overview' ? <CostsOverview report={economics} agent={agent} sheet={sheet} onPick={setPicked} /> : null}
          {view === 'cards' ? <CostsCards report={economics} agent={agent} /> : null}
          {view === 'returns' ? <CostsReturns report={economics} /> : null}
        </div>
        <CostsPrices report={economics} isOpen={prices} onClose={() => setPrices(false)} />
      </div>
    </CanvasWorkspace>
  );
}
