// The Costs tab. "My costs" is a sheet of all the projects of this computer; then a sheet of this project that answers the questions, and two lists
// behind it: the cards one by one, and what was done twice and why.
// The numbers come from the usage ledger (board/usage.json), collected from the agent logs with the button here. A board on a server gets them from
// the computers where the agents work (server/usage/send.ts).
import { useCallback, useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton, CtbLoadingState, CtbRadioGroup } from '../design-system';
import { harnessTitle } from '../domain/economics';
import type { CollectReport } from '../api/client';
import type { Format } from '../export/report';
import { count, t } from '../i18n';
import { CanvasWorkspace } from '../workspace/CanvasWorkspace';
import { useSheet } from './CostsCanvas';
import { CostsCards } from './CostsCards';
import { COSTS_SHEET, CostsOverview } from './CostsOverview';
import { CostsPrices } from './CostsPrices';
import { CostsReturns } from './CostsReturns';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { MY_SHEET, MySpending, PeriodPicker } from './MySpending';
import type { Period } from './MySpending';
import { TakeAway } from './TakeAway';
import type { Taken } from './formats';
import styles from './Economics.module.css';

type View = 'mine' | 'overview' | 'cards' | 'returns';
const VIEW_KEY = 'kanban-costs-view';
const PERIOD_KEY = 'kanban-costs-days';
function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* a convenience, not data */
  }
}
/** The sheet a person looks at stays from project to project: a choice of the eye, like the places of the tiles. */
const viewFrom = (word: string | null, all: boolean): View => (word === 'mine' ? (all ? 'mine' : 'overview') : word === 'cards' || word === 'returns' ? word : 'overview');
const daysFrom = (word: string | null): Period => ([7, 30, 90, 365] as const).find((x) => String(x) === word) ?? (word === 'null' ? null : 30);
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
  const { economics, economicsError, collecting, collectUsage, can, tenant, openCardOf } = useKanban();
  // A board on a server has the costs of all the projects on a page of its own.
  const [view, setView] = useState<View>(() => viewFrom(kept(VIEW_KEY), can.folder));
  const [days, setDays] = useState<Period>(() => daysFrom(kept(PERIOD_KEY)));
  const [about, setAbout] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [prices, setPrices] = useState(false);
  const [take, setTake] = useState<{ readonly get: (format: Format) => Promise<Taken> } | null>(null);
  const onTake = useCallback((get: ((format: Format) => Promise<Taken>) | null) => setTake(get && { get }), []);
  const [missing, setMissing] = useState<{ readonly open: () => void } | null>(null);
  const onMissing = useCallback((open: (() => void) | null) => setMissing(open && { open }), []);
  // One layout for all the projects: what stands where is a habit of the eye.
  const sheet = useSheet('costs', COSTS_SHEET);
  const mySheet = useSheet('my-costs', MY_SHEET);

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
              ...(can.folder ? [{ value: 'mine', label: t('My costs', 'Мои расходы') }] : []),
              { value: 'overview', label: can.folder ? tenant : t('Overview', 'Главное') },
              { value: 'cards', label: t('Cards', 'Карточки') },
              { value: 'returns', label: t('Returns', 'Возвраты') },
            ]}
            value={view}
            onChange={(v) => {
              setView(v as View);
              keep(VIEW_KEY, v);
            }}
          />
          {view === 'mine' ? (
            <PeriodPicker
              value={days}
              onChange={(x) => {
                setDays(x);
                keep(PERIOD_KEY, String(x));
              }}
            />
          ) : null}
          <span className={styles.barNote} role="status" title={(said === null ? about : said) ?? undefined}>
            {said ?? <Age at={economics.ledger_updated_at} />}
            {said === null && about !== null ? `. ${about}` : null}
          </span>
          {view === 'mine' && missing ? (
            <CtbButton variant="primary" size="sm" onPress={missing.open} data-kanban-missing-fee="">
              <CtbIcon name="coins" size="sm" />
              {t('Write the price of the subscription', 'Вписать цену подписки')}
            </CtbButton>
          ) : null}
          {can.folder ? (
            <CtbButton variant="secondary" size="sm" isLoading={collecting} onPress={() => void collect()} data-kanban-collect="">
              <CtbIcon name="inbox" size="sm" />
              {t('Count again', 'Пересчитать')}
            </CtbButton>
          ) : null}
          {can.folder ? (
            <CtbButton variant="secondary" size="sm" onPress={() => setPrices(true)} data-kanban-prices="">
              <CtbIcon name="receipt" size="sm" />
              {t('Prices and billing', 'Цены и оплата')}
            </CtbButton>
          ) : null}
          {view === 'mine' ? <TakeAway get={take?.get ?? null} onTrouble={setFailed} /> : null}
          {[view === 'overview' ? sheet : view === 'mine' ? mySheet : null].map((x) => (x?.own ? <CtbIconButton key={view} icon="reset" label={t('Put the tiles back as they were', 'Вернуть плитки как были')} onPress={x.reset} /> : null))}
        </div>
        {failed ? <p className={styles.error}>{failed}</p> : null}
        {economicsError ? <p className={styles.error}>{economicsError}</p> : null}
        <div className={styles.view}>
          {view === 'mine' ? <MySpending days={days} sheet={mySheet} stamp={economics} onCard={openCardOf} onTake={onTake} onSay={setAbout} onMissing={onMissing} /> : null}
          {view === 'overview' ? <CostsOverview report={economics} agent={agent} sheet={sheet} onPick={setPicked} /> : null}
          {view === 'cards' ? <CostsCards report={economics} agent={agent} /> : null}
          {view === 'returns' ? <CostsReturns report={economics} /> : null}
        </div>
        <CostsPrices report={economics} isOpen={prices} onClose={() => setPrices(false)} />
      </div>
    </CanvasWorkspace>
  );
}
