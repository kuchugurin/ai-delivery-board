// The sheet of the costs of one project. The six numbers first, by days; beside them what is left to do and what was sent back; then the tasks, and
// then who has spent, on what, and what came of it. A person moves the tiles as they like.
import { useMemo, useState } from 'react';
import { CtbEmptyState } from '../design-system';
import { placeTitle } from '../domain/board';
import type { Place } from '../domain/board';
import { billingTitle, formatTokens, formatUsdAbout, formatUsdShort, harnessTitle, isAccepted, totalTokens } from '../domain/economics';
import type { AgentProfile, DaySpend, EconomicsReport, Spend } from '../domain/economics';
import { FATES, fateOf, insightsOf, returnsPicture, spentBy } from '../domain/insights';
import type { Insights, ReturnsPicture } from '../domain/insights';
import { count, locale, t } from '../i18n';
import { CostsCanvas } from './CostsCanvas';
import type { Sheet } from './CostsCanvas';
import { chart } from './CostsChart';
import type { ChartCut, Series } from './CostsChart';
import { Info } from './CostsParts';
import { table } from './CostsTable';
import type { Column, TableLine } from './CostsTable';
import { Badge, FATE, FateBadge, Read, paintOf, percent, toneOf } from './CostsTiles';
import { modelTitle } from './EconomicsBlock';
import { trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { PAID, lengthOf, metricsOf, moneyColumns, sayOf, spending, valuesOf } from './measures';
import type { Measure, Spent } from './measures';
import { beside, rows, under } from './layout';
import { bucketName, bucketShort } from './scale';

const tasks = (n: number) => count(n, ['task', 'tasks'], ['задача', 'задачи', 'задач']);
const times = (x: number) => x.toLocaleString(locale(), { maximumFractionDigits: 1 });

const howSpent = () => [
  {
    term: t('Whose tokens', 'Чьи токены'),
    text: t('They go to the card the agent touched next on the board, the tail of a session to the last one.', 'Отходят карточке, которую агент тронул на доске следующей, хвост сессии - последней.'),
  },
  {
    term: t('Subscription', 'Подписка'),
    text: t('It does not pay per token. Its number is the price of the same usage through the API, for comparison.', 'За токены не платит. Её цифра - цена того же расхода по API, для сравнения.'),
  },
  { term: t('Days', 'Дни'), text: t('A session counts on the day it ended.', 'Сессия считается в тот день, когда закончилась.') },
];
const howAhead = () => [
  { term: t('One card', 'Одна карточка'), text: t('Its estimate, and without one the usual cost of its size, less what it has already spent.', 'Её оценка, а без неё обычная цена её размера, за вычетом уже потраченного.') },
  { term: t('The sum', 'Сумма'), text: t('All open cards, from Inbox to Verify, with the same tokens at the price of each agent.', 'Все открытые карточки, от Inbox до Verify, с теми же токенами по цене каждого агента.') },
  { term: t('The chosen agent', 'Выбранный агент'), text: t('It is the one the sections count what is ahead with.', 'По нему считается, сколько впереди у разделов.') },
];

const spentOf = (x: Pick<Spend, 'api_usd' | 'paid_usd' | 'tokens'>): Spent => ({ usd: x.api_usd, api: x.paid_usd, tokens: totalTokens(x.tokens) });
const addUp = (list: readonly Spent[]): Spent => list.reduce<Spent>((n, x) => ({ usd: n.usd + x.usd, api: n.api + x.api, tokens: n.tokens + x.tokens }), { usd: 0, api: 0, tokens: 0 });

/** The spend divided by models, by payment, by what came of it, by sections. A colour means the same here and in the tables. */
function cutsOf(report: EconomicsReport, i: Insights, measure: Measure): ChartCut[] {
  const single = (id: Measure, title: string, values: readonly number[]): ChartCut[] => [{ id, title: '', series: [{ id, title, paint: toneOf(1), values }] }];
  if (measure === 'accepted') return single('accepted', t('Accepted by a person', 'Принял человек'), i.time.buckets.map((b) => b.accepted));
  if (measure === 'usual') return single('usual', t('Half of the tasks cost less', 'Половина задач дешевле'), i.time.buckets.map((b) => b.usual ?? 0));
  const of = (x: DaySpend): number => (measure === 'tokens' ? x.tokens : measure === 'usd' || (measure === 'api') === (x.billing === 'api') ? x.api_usd : 0);
  const cards = new Map(report.cards.map((c) => [c.id, c]));
  const models = modelsOf(report);
  const parts = (idOf: (x: DaySpend) => string) => new Map([...spentBy(report, i.time, idOf, of)].filter(([, values]) => values.some((x) => x > 0)));
  /** Those that have a colour, each by itself, and the others together. */
  const series = (idOf: (x: DaySpend) => string, order: readonly string[], rest: string, nameOf: (id: string) => string): Series[] => {
    const found = parts((x) => (order.slice(0, COLOURS).includes(idOf(x)) ? idOf(x) : ''));
    return [...order.slice(0, COLOURS), ''].flatMap((id, n) => {
      const values = found.get(id);
      return values ? [{ id, title: id === '' ? rest : nameOf(id), paint: toneOf(id === '' ? null : n + 1), values }] : [];
    });
  };
  const fates = parts((x) => (x.card === null ? 'outside' : fateOf(cards.get(x.card)?.place ?? null)));
  const paid = parts((x) => x.billing);
  const sections = i.sections.map((s) => s.section).filter((s) => s !== '');
  const cuts: ChartCut[] = [{ id: 'model', title: t('Models', 'Модели'), series: series((x) => x.model, models, t('The rest', 'Остальные'), (id) => modelTitle(report.config, id)) }];
  if (paid.size > 1) cuts.push({ id: 'paid', title: t('Payment', 'Оплата'), series: (['subscription', 'api'] as const).map((id) => ({ id, title: PAID[id].title(), paint: PAID[id].paint, values: paid.get(id) ?? [] })) });
  cuts.push({ id: 'fate', title: t('Results', 'Результат'), series: FATES.flatMap((id) => (fates.has(id) ? [{ id, title: FATE[id].title(), paint: FATE[id].paint, values: fates.get(id) ?? [] }] : [])) });
  if (sections.length > 0) cuts.push({ id: 'section', title: t('Sections', 'Разделы'), series: series((x) => (x.card === null ? '' : (cards.get(x.card)?.section ?? '')), sections, t('Everything else', 'Остальное'), (id) => id) });
  return cuts;
}

/** Lines with a colour of their own; the rest are grey. */
const COLOURS = 7;
const colourIn = (order: readonly string[], id: string): number | null => {
  const n = order.indexOf(id);
  return n < 0 || n >= COLOURS ? null : n + 1;
};
const byCost = (report: EconomicsReport) => [...report.total.lines].sort((a, b) => (b.api_usd ?? 0) - (a.api_usd ?? 0) || totalTokens(b.tokens) - totalTokens(a.tokens));
/** Who has spent, then who could: the order gives a model its colour. */
const modelsOf = (report: EconomicsReport): string[] => [...new Set([...byCost(report).map((l) => l.model), ...report.config.agents.map((a) => a.model)])];
const letter = (title: string) => title.slice(0, 1).toUpperCase();
const noPrice = () => t('no price', 'нет цены');

const fatesOf = (report: EconomicsReport, i: Insights, measure: Measure): TableLine[] =>
  i.fates.flatMap((f): TableLine[] => {
    const x = f.id === 'outside' ? spentOf(report.unattributed) : addUp(report.cards.filter((c) => fateOf(c.place) === f.id).map((c) => spentOf(c.actual)));
    if (x.tokens === 0) return [];
    return [{ id: f.id, lead: <FateBadge fate={f.id} />, title: FATE[f.id].title(), values: { ...valuesOf(x), cards: f.cards }, ...lengthOf(x, measure), paint: FATE[f.id].paint, hint: f.id === 'outside' ? t('Sessions without a card', 'Сессии без карточки') : tasks(f.cards) }];
  });

function tasksOf(report: EconomicsReport, i: Insights, measure: Measure, open: (id: string) => void): TableLine[] {
  const above = new Map(i.above.map((x) => [x.card.id, x]));
  const models = modelsOf(report);
  return report.cards
    .filter((c) => totalTokens(c.actual.tokens) > 0)
    .map((c): TableLine => {
      const x = above.get(c.id);
      const spent = spentOf(c.actual);
      const model = c.actual.lines[0]?.model ?? ''; // the one with the most tokens
      return {
        id: c.id,
        lead: <FateBadge fate={fateOf(c.place)} />,
        title: c.title || c.id,
        values: {
          ...valuesOf(spent),
          ...(c.actual.unpriced && spent.usd === 0 ? { usd: noPrice() } : {}),
          model: modelTitle(report.config, model),
          section: c.section,
          place: c.place === null ? t('deleted', 'удалена') : placeTitle(c.place as Place),
          times: x?.times ?? null,
        },
        ...lengthOf(spent, measure),
        paint: toneOf(colourIn(models, model)),
        hint: [c.title, c.id, FATE[fateOf(c.place)].title(), ...(x ? [t(`${trackTitle(c.track)} usually costs ${formatUsdShort(x.usual)}`, `обычная цена ${trackTitle(c.track)}: ${formatUsdShort(x.usual)}`)] : [])].filter(Boolean).join(', '),
        // An archived card opens in the archive; a deleted one is not anywhere.
        ...(c.place === null ? {} : { open: () => open(c.id) }),
      };
    });
}
const taskColumns = (sections: boolean): Column[] => {
  const [usd, subscription, api, tokens] = moneyColumns();
  return [
    usd,
    tokens,
    { id: 'model', title: t('Model', 'Модель'), wide: 122 },
    { id: 'times', title: t('To the usual', 'К обычной'), wide: 72, say: (n) => `x${times(n)}` },
    ...(sections ? [{ id: 'section', title: t('Section', 'Раздел'), wide: 96 }] : []),
    { id: 'place', title: t('Where it is', 'Где она'), wide: 70 },
    subscription,
    api,
  ];
};

function sectionsOf(report: EconomicsReport, i: Insights, measure: Measure): TableLine[] {
  const named = i.sections.map((s) => s.section).filter((s) => s !== '');
  return i.sections.map((s) => {
    const x = addUp(report.cards.filter((c) => c.section === s.section && fateOf(c.place) !== 'dropped').map((c) => spentOf(c.actual)));
    const colour = colourIn(named, s.section);
    return {
      id: s.section || 'none',
      lead: <Badge {...(s.section ? { letter: letter(s.section) } : { icon: 'layers' as const })} paint={paintOf(colour)} />,
      title: s.section || t('No section', 'Без раздела'),
      values: { ...valuesOf(x), cards: s.cards, ahead: s.ahead },
      ...lengthOf(x, measure),
      paint: toneOf(colour),
      hint: tasks(s.cards),
    };
  });
}

const spendersOf = (report: EconomicsReport, measure: Measure): TableLine[] => {
  const models = modelsOf(report);
  return byCost(report).map((l) => {
    const x: Spent = { usd: l.api_usd ?? 0, api: l.paid_usd ?? 0, tokens: totalTokens(l.tokens) };
    const title = modelTitle(report.config, l.model);
    const colour = colourIn(models, l.model);
    return {
      id: `${l.harness}|${l.model}|${l.billing}`,
      lead: <Badge letter={letter(title)} paint={paintOf(colour)} />,
      title,
      values: { ...valuesOf(x), ...(l.api_usd === null ? { usd: noPrice() } : {}), paid: billingTitle(l.billing), program: harnessTitle(l.harness) },
      ...lengthOf(x, measure),
      paint: toneOf(colour),
      hint: [harnessTitle(l.harness), billingTitle(l.billing), count(l.sessions, ['session', 'sessions'], ['сессия', 'сессии', 'сессий'])].join(', '),
    };
  });
};

/** The same open work with each agent. */
function aheadWith(report: EconomicsReport, chosen: AgentProfile | undefined, pick: (id: string) => void): TableLine[] {
  const models = modelsOf(report);
  return report.config.agents.map((a) => {
    const { usd, tokens, known } = insightsOf(report, a.id).ahead;
    const title = modelTitle(report.config, a.model);
    const colour = colourIn(models, a.model);
    const size = known === 0 ? 0 : (usd ?? 0);
    return {
      id: a.id,
      lead: <Badge letter={letter(title)} paint={paintOf(colour)} />,
      title,
      values: { usd: usd === null ? noPrice() : size, tokens: known === 0 ? 0 : tokens, paid: billingTitle(a.billing) },
      size,
      light: a.billing === 'api' ? size : 0,
      paint: toneOf(colour),
      hint: a.title,
      chosen: a.id === chosen?.id,
      open: () => pick(a.id),
    };
  });
}

function kindsOf(report: EconomicsReport, { kinds }: Insights, measure: Measure): TableLine[] {
  const { tokens } = report.total;
  const whole = kinds.again + kinds.fresh + kinds.answers;
  const kind = (id: string, title: string, usd: number, many: number, hint: string): TableLine => ({ id, title, values: { usd, tokens: many, share: percent(usd, whole) }, size: measure === 'tokens' ? many : usd, paint: toneOf(1), hint });
  return [
    kind('again', t('Read again', 'Перечитывание'), kinds.again, tokens.cache_read, t('A new talk for a new card costs less', 'Новый разговор под новую карточку дешевле')),
    kind('fresh', t('New context', 'Новый контекст'), kinds.fresh, tokens.input + tokens.cache_write_5m + tokens.cache_write_1h, t('Files, rules, tasks', 'Файлы, правила, задачи')),
    kind('answers', t('Answers and code', 'Ответы и код'), kinds.answers, tokens.output, t('What the agent wrote itself', 'То, что агент написал сам')),
  ].filter((x) => x.size > 0);
}

function returnsOf(report: EconomicsReport, picture: ReturnsPicture): TableLine[] {
  if (picture.checked === 0) return [];
  const back = new Set(picture.list.map((x) => x.card.id));
  const reached = report.cards.filter((c) => back.has(c.id) || (c.place !== null && c.place !== 'trash' && (c.place === 'verify' || isAccepted(c.place))));
  const line = (id: string, icon: 'check' | 'undo', paint: string, title: string, cards: number, list: typeof reached): TableLine => {
    const { usd } = addUp(list.map((c) => spentOf(c.actual)));
    return { id, lead: <Badge icon={icon} paint={paint} />, title, values: { cards, usd, share: percent(cards, picture.checked) }, size: cards, paint, hint: t(`of ${picture.checked} that reached Verify`, `из ${picture.checked}, дошедших до Verify`) };
  };
  return [
    line('clean', 'check', FATE.accepted.paint, t('Without returns', 'Без возвратов'), picture.checked - picture.cards, reached.filter((c) => !back.has(c.id))),
    line('returned', 'undo', paintOf(4), t('Sent back', 'Возвращали'), picture.cards, reached.filter((c) => back.has(c.id))),
  ];
}

/** One large tile and two beside it, then the tables. One grid: the edges of all the tiles stand in line. */
export const COSTS_SHEET = under(
  beside(['spent', 16], 6, ['ahead', 'returns']),
  rows([9, [['tasks', 8], ['sections', 4]]], [7, [['spenders', 4], ['kinds', 4], ['fates', 4]]]),
);

interface CostsOverviewProps {
  readonly report: EconomicsReport;
  readonly agent: AgentProfile | undefined;
  readonly sheet: Sheet;
  readonly onPick: (agent: string) => void;
}
export function CostsOverview({ report, agent, sheet, onPick }: CostsOverviewProps) {
  const { can, board, openCardRef } = useKanban();
  const i = useMemo(() => insightsOf(report, agent?.id ?? ''), [report, agent]);
  const returns = useMemo(() => returnsPicture(board ?? { cards: [], archive: [], trash: [] }), [board]);
  const [at, setAt] = useState<number | null>(null);
  const [cut, onCut] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure>('usd');
  if (totalTokens(report.total.tokens) === 0) {
    return (
      <CtbEmptyState
        icon="coins"
        title={t('No spend yet', 'Расхода пока нет')}
        description={
          can.folder
            ? t('"Count again" reads the sessions of Claude Code, Codex and opencode on this computer.', '"Пересчитать" прочитает сессии Claude Code, Codex и opencode на этом компьютере.')
            : t('The numbers come from the computers where the agents work. Connect one on the page "Costs" in the menu.', 'Числа присылают компьютеры, на которых работают агенты. Подключить их можно на странице "Экономика" в меню.')
        }
      />
    );
  }
  const { step, buckets } = i.time;
  const by = spending(measure);
  const [usd, subscription, api, tokens] = moneyColumns();
  const cards: Column = { id: 'cards', title: t('Tasks', 'Задачи'), wide: 56, say: String, adds: true };
  const share: Column = { id: 'share', title: t('Share', 'Доля'), wide: 44 };
  const paid: Column = { id: 'paid', title: t('Payment', 'Оплата'), wide: 78 };
  return (
    <Read.Provider value={{ at, setAt, nameOf: (n) => bucketName(step, buckets[n]?.start ?? '') }}>
      <CostsCanvas
        label={t('Costs', 'Экономика')}
        sheet={sheet}
        widgets={[
          chart({
            id: 'spent',
            title: t('Spend', 'Расход'),
            info: <Info title={t('Spend', 'Расход')} info={howSpent()} />,
            metrics: metricsOf(
              { ...spentOf(report.total), accepted: report.cards.filter((c) => c.place !== null && isAccepted(c.place)).length, usual: i.usual },
              (n) => buckets[n] ?? { usd: 0, api: 0, tokens: 0 },
            ),
            metric: measure,
            onMetric: (id) => setMeasure(id as Measure),
            span: t('All the time', 'Всё время'),
            cuts: cutsOf(report, i, measure),
            chosen: cut,
            onCut,
            say: sayOf(measure),
            under: (n) => bucketShort(step, buckets[n]?.start ?? ''),
          }),
          table({
            id: 'ahead',
            title: t('Ahead', 'Осталось сделать'),
            info: <Info title={t('Ahead', 'Осталось сделать')} info={howAhead()} />,
            about: i.ahead.known < i.ahead.open ? t(`${i.ahead.known} of ${tasks(i.ahead.open)}`, `${i.ahead.known} из ${tasks(i.ahead.open)}`) : tasks(i.ahead.open),
            head: t('Agent', 'Агент'),
            columns: [{ ...usd, say: formatUsdAbout }, { ...tokens, say: formatTokens }, paid],
            by: 'usd',
            lines: aheadWith(report, agent, onPick),
            empty: t('No agent is written down in the settings.', 'В настройках нет ни одного агента.'),
          }),
          table({
            id: 'returns',
            title: t('Returns', 'Возвраты'),
            head: t('Reached Verify', 'Дошли до Verify'),
            columns: [cards, usd, share],
            by: 'cards',
            lines: returnsOf(report, returns),
            empty: t('No card has reached Verify yet.', 'До Verify ещё не дошла ни одна карточка.'),
          }),
          table({ id: 'tasks', title: t('Tasks', 'Задачи'), head: t('Task', 'Задача'), columns: taskColumns(i.sections.some((s) => s.section !== '')), by, lines: tasksOf(report, i, by, openCardRef) }),
          table({ id: 'sections', title: t('Sections', 'Разделы'), head: t('Section', 'Раздел'), columns: [usd, { id: 'ahead', title: t('Ahead', 'Впереди'), wide: 62, say: formatUsdAbout, adds: true }, cards, tokens, subscription, api], by, lines: sectionsOf(report, i, by) }),
          table({ id: 'spenders', title: t('Models', 'Модели'), head: t('Model', 'Модель'), columns: [usd, tokens, paid, { id: 'program', title: t('Program', 'Программа'), wide: 88 }], by: by === 'subscription' || by === 'api' ? 'usd' : by, lines: spendersOf(report, by) }),
          table({ id: 'kinds', title: t('What the tokens went to', 'На что ушли токены'), head: t('Tokens', 'Токены'), columns: [usd, tokens, share], by: by === 'tokens' ? 'tokens' : 'usd', lines: kindsOf(report, i, by), empty: t('No model here has a price.', 'Ни у одной модели здесь нет цены.') }),
          table({ id: 'fates', title: t('What came of it', 'Что из этого вышло'), head: t('Result', 'Результат'), columns: [usd, cards, tokens, subscription, api], by, lines: fatesOf(report, i, by) }),
        ]}
      />
    </Read.Provider>
  );
}
