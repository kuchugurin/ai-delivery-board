// The Costs tab: four questions, a view for each. The overview says what the work costs and where the money went; the cards
// show it one by one; the agents show who spends, on what, and what the open work would cost with another one; the returns show
// what was done twice and why. The numbers come
// from the usage ledger (board/usage.json), collected from the agent logs with the button here.
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbLoadingState, CtbRadioGroup } from '../design-system';
import { harnessTitle } from '../domain/economics';
import type { CollectReport } from '../api/client';
import { count, t } from '../i18n';
import { CostsAgents } from './CostsAgents';
import { CostsCards } from './CostsCards';
import { CostsOverview } from './CostsOverview';
import { CostsReturns } from './CostsReturns';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import styles from './Economics.module.css';

type View = 'overview' | 'cards' | 'agents' | 'returns';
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
  const { economics, economicsError, collecting, collectUsage } = useKanban();
  const [view, setView] = useState<View>('overview');
  const [picked, setPicked] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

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
            { value: 'agents', label: t('Agents', 'Агенты') },
            { value: 'returns', label: t('Returns', 'Возвраты') },
          ]}
          value={view}
          onChange={(v) => setView(v as View)}
        />
        <span className={styles.barNote} role="status">
          {said ?? <Age at={economics.ledger_updated_at} />}
        </span>
        <CtbButton variant="secondary" size="sm" isLoading={collecting} onPress={() => void collect()} data-kanban-collect="">
          <CtbIcon name="download" size="sm" />
          {t('Count again', 'Пересчитать')}
        </CtbButton>
      </div>
      {failed ? <p className={styles.error}>{failed}</p> : null}
      {economicsError ? <p className={styles.error}>{economicsError}</p> : null}
      {view === 'overview' ? <CostsOverview report={economics} agent={agent} /> : null}
      {view === 'cards' ? <CostsCards report={economics} agent={agent} /> : null}
      {view === 'agents' ? <CostsAgents report={economics} agent={agent} onPick={setPicked} /> : null}
      {view === 'returns' ? <CostsReturns report={economics} /> : null}
    </div>
  );
}
