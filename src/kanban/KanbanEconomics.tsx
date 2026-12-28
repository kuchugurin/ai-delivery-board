// The Costs tab. "My costs" is a sheet of all the projects of this computer; then three of this project: all of it at once, what a card
// costs, and what was done twice, why and for how much.
// The numbers come from the usage ledger (board/usage.json), collected from the agent logs with the button here. A board on a server gets them from
// the computers where the agents work (server/usage/send.ts).
import { useCallback, useMemo, useState } from 'react';
import { CtbButton, CtbFieldInfo, CtbIcon, CtbIconButton, CtbLoadingState, CtbRadioGroup } from '../design-system';
import { dayOf } from '../domain/economics';
import { comparedWith, periodOf } from '../domain/period';
import type { Format } from '../export/report';
import { count, t } from '../i18n';
import { CanvasWorkspace } from '../workspace/CanvasWorkspace';
import { useSheet } from './CostsCanvas';
import { CARDS_SHEET, CostsCards } from './CostsCards';
import { COSTS_SHEET, CostsOverview } from './CostsOverview';
import { CostsPrices } from './CostsPrices';
import { CostsReturns, RETURNS_SHEET } from './CostsReturns';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { MY_SHEET, MySpending } from './MySpending';
import { PeriodPicker, askedFrom } from './Period';
import type { Looked } from './Period';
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
const DAY_MS = 24 * 60 * 60 * 1000;

/** How old the numbers are. Only what is older than a day is worth a line: the work since then is not in them. */
function Age({ at }: { readonly at: string }) {
  if (at === '') return <>{t('Not counted yet', 'Расход ещё не считали')}</>;
  const days = Math.floor((Date.now() - Date.parse(at)) / DAY_MS);
  const long = count(days, ['day', 'days'], ['день', 'дня', 'дней']);
  return days > 0 ? <span className={styles.old}>{t(`Counted ${long} ago`, `Посчитано ${long} назад`)}</span> : null;
}

export function KanbanEconomics() {
  const { economics, economicsError, collecting, collectUsage, can, tenant, openCardOf, onBudget } = useKanban();
  // A board on a server has the costs of all the projects on a page of its own.
  const [view, setView] = useState<View>(() => viewFrom(kept(VIEW_KEY), can.folder));
  // One time for all the sheets, once it is chosen. Until then a project is shown from its beginning, and all the projects for the last days.
  const [chosen, setChosen] = useState(() => askedFrom(kept(PERIOD_KEY)));
  const asked = chosen ?? (view === 'mine' ? '30' : '0');
  const [about, setAbout] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [prices, setPrices] = useState(false);
  const [take, setTake] = useState<{ readonly get: (format: Format) => Promise<Taken> } | null>(null);
  const onTake = useCallback((get: ((format: Format) => Promise<Taken>) | null) => setTake(get && { get }), []);
  const [missing, setMissing] = useState<{ readonly open: () => void } | null>(null);
  const onMissing = useCallback((open: (() => void) | null) => setMissing(open && { open }), []);
  // One layout for all the projects: what stands where is a habit of the eye.
  const sheet = useSheet('costs', COSTS_SHEET);
  const mySheet = useSheet('my-costs', MY_SHEET);
  const cardsSheet = useSheet('costs-cards', CARDS_SHEET);
  const returnsSheet = useSheet('costs-returns', RETURNS_SHEET);

  const time = useMemo((): Looked | null => {
    if (economics === null || asked === '0') return null;
    const days = economics.days.map((x) => x.day).sort();
    // A server counts days by the clock of the organisation: there it may be tomorrow already.
    const to = [dayOf(new Date().toISOString()), days.at(-1) ?? ''].sort()[1] ?? '';
    const period = periodOf(asked, to, days[0] ?? null);
    return { ...period, id: asked, was: comparedWith(period, days[0] ?? null) };
  }, [economics, asked]);

  const collect = async () => {
    const r = await collectUsage();
    setFailed(r.ok ? null : r.message);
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
              { value: 'returns', label: t('Rework', 'Переделки') },
            ]}
            value={view}
            onChange={(v) => {
              setView(v as View);
              keep(VIEW_KEY, v);
            }}
          />
          <PeriodPicker
            value={asked}
            onChange={(x) => {
              setChosen(x);
              keep(PERIOD_KEY, x);
            }}
          />
          <CtbFieldInfo
            label={t('What is counted here', 'Что сюда вошло')}
            placement="bottom start"
            parts={[
              { term: t('Counted', 'Посчитано'), text: economics.ledger_updated_at === '' ? t('not yet', 'ещё нет') : formatDate(economics.ledger_updated_at.slice(0, 10)) },
              ...(view === 'mine' && about !== null ? [{ term: t('Matched', 'Распознано'), text: about }] : []),
            ]}
          />
          <span className={styles.barNote} role="status">
            <Age at={economics.ledger_updated_at} />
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
          {onBudget ? (
            <CtbButton variant="secondary" size="sm" onPress={() => onBudget(asked)} data-kanban-budget="">
              <CtbIcon name="levels" size="sm" />
              {t('Limits and budget', 'Лимиты и бюджет')}
            </CtbButton>
          ) : null}
          {view === 'mine' ? <TakeAway get={take?.get ?? null} onTrouble={setFailed} /> : null}
          {[{ overview: sheet, mine: mySheet, cards: cardsSheet, returns: returnsSheet }[view]].map((x) => (x.own ? <CtbIconButton key={view} icon="reset" label={t('Put the tiles back as they were', 'Вернуть плитки как были')} onPress={x.reset} /> : null))}
        </div>
        {failed ? <p className={styles.error}>{failed}</p> : null}
        {economicsError ? <p className={styles.error}>{economicsError}</p> : null}
        <div className={styles.view}>
          {view === 'mine' ? <MySpending asked={asked} sheet={mySheet} stamp={economics} onCard={openCardOf} onTake={onTake} onSay={setAbout} onMissing={onMissing} /> : null}
          {view === 'overview' ? <CostsOverview report={economics} time={time} agent={agent} sheet={sheet} onPick={setPicked} /> : null}
          {view === 'cards' ? <CostsCards report={economics} time={time} agent={agent} sheet={cardsSheet} /> : null}
          {view === 'returns' ? <CostsReturns report={economics} time={time} sheet={returnsSheet} /> : null}
        </div>
        <CostsPrices report={economics} isOpen={prices} onClose={() => setPrices(false)} />
      </div>
    </CanvasWorkspace>
  );
}
