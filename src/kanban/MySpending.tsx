// "My costs": the sheet of everything the agents of one person have spent, on all the projects of this computer. The numbers of the chosen time first,
// beside them what was really paid and what an accepted task takes; then the projects and the tasks; then on what, by whom, and what came of it.
// It is counted by domain/spending.ts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CtbEmptyState, CtbIconButton, CtbLoadingState, CtbRadioGroup } from '../design-system';
import { api } from '../api/client';
import { formatUsdShort, harnessTitle } from '../domain/economics';
import type { HarnessId } from '../domain/economics';
import { FATES, fateOf } from '../domain/insights';
import type { Fate } from '../domain/insights';
import { FEW, groupBy, spendingOf } from '../domain/spending';
import type { Book, Program, Row, Sums } from '../domain/spending';
import type { Format } from '../export/report';
import { count, locale, t } from '../i18n';
import { CostsCanvas } from './CostsCanvas';
import type { Sheet } from './CostsCanvas';
import { chart } from './CostsChart';
import type { ChartCut } from './CostsChart';
import { Info } from './CostsParts';
import { table } from './CostsTable';
import type { Column, TableLine } from './CostsTable';
import { Badge, FATE, FateBadge, Read, paintOf, percent, toneOf } from './CostsTiles';
import { SubscriptionPrices } from './SubscriptionPrice';
import { PAID, changeColumn, changeOf, lengthOf, metricsOf, moneyColumns, sayOf, spending, valuesOf } from './measures';
import type { Measure } from './measures';
import { myReport } from './myReport';
import type { Taken } from './formats';
import { rows, under } from './layout';
import type { Layout } from './layout';
import { bucketName, bucketShort } from './scale';
import { boundWords } from './words';
import styles from './Economics.module.css';

/** The numbers of a task are all seen at once: that tile is a row higher than the one over it. */
const TOP: Layout = [{ id: 'spent', x: 0, y: 0, w: 16, h: 13 }, { id: 'money', x: 16, y: 0, w: 8, h: 6 }, { id: 'price', x: 16, y: 6, w: 8, h: 7 }];
export const MY_SHEET = under(TOP, rows([8, [['projects', 12], ['tasks', 12]]], [7, [['models', 8], ['programs', 8], ['fates', 8]]]));

const PERIODS = [7, 30, 90, 365, null] as const;
export type Period = (typeof PERIODS)[number];
const periodTitle = (days: Period): string =>
  days === null ? t('All the time', 'Всё время') : days === 365 ? t('Year', 'Год') : count(days, ['day', 'days'], ['день', 'дня', 'дней']);
export const PeriodPicker = ({ value, onChange }: { readonly value: Period; readonly onChange: (days: Period) => void }) => (
  <CtbRadioGroup
    label={t('For what time', 'За какое время')}
    labelHidden
    variant="segmented"
    orientation="horizontal"
    items={PERIODS.map((x) => ({ value: String(x), label: periodTitle(x) }))}
    value={String(value)}
    onChange={(x) => onChange(PERIODS.find((p) => String(p) === x) ?? null)}
  />
);

const COLOURS = 7;
const colourIn = (order: readonly string[], id: string): number | null => ((n) => (n < 0 || n >= COLOURS ? null : n + 1))(order.indexOf(id));
const letter = (title: string) => title.slice(0, 1).toUpperCase();
const howPaid = () => [
  { term: PAID.api.title(), text: t('Tokens by their price where every token is paid for. Not compared with invoices.', 'Токены по их цене там, где платят за каждый токен. Со счетами не сверено.') },
  { term: PAID.subscription.title(), text: t('Tokens are not paid for. It is what the same work would cost through the API.', 'За токены не платят. Это цена той же работы по API.') },
  { term: t('Price of the subscription', 'Цена подписки'), text: t('What is really paid for it. A day costs its part of the month, also without work.', 'Сколько за неё платят на самом деле. День стоит свою часть месяца, и без работы тоже.') },
];

/** The order of all the time gives a colour: it stays the same whatever is chosen. */
function ordersOf(book: Book) {
  const all: Row[] = book.projects.flatMap((p) => p.days.map((d) => ({ ...d, project: p.name })));
  const of = (idOf: (r: Row) => string) => groupBy(all, idOf).map((g) => g.id);
  return { projects: of((r) => r.project), models: of((r) => r.model), programs: of((r) => r.harness) };
}

function useBook(stamp: unknown) {
  const [book, setBook] = useState<Book | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  useEffect(() => {
    let left = false;
    api.spending().then(
      ({ spending: next }) => left || (setBook(next), setTrouble(null)),
      (e: unknown) => left || setTrouble((e as Error).message),
    );
    return () => {
      left = true;
    };
  }, [stamp]);
  return { book, setBook, trouble };
}

interface MySpendingProps {
  readonly days: Period;
  readonly sheet: Sheet;
  /** The logs or a board were read again when it changes. */
  readonly stamp: unknown;
  readonly onCard: (project: string, id: string) => void;
  /** How the sheet is taken away as a file; the button stands among those of the tab. */
  readonly onTake: (get: ((format: Format) => Promise<Taken>) | null) => void;
  /** What is said beside the buttons of the tab. */
  readonly onSay: (words: string | null) => void;
  /** Opens the window for the price of a subscription that nobody has written down; `null`: none is missing. */
  readonly onMissing: (open: (() => void) | null) => void;
}
export function MySpending({ days, sheet, stamp, onCard, onTake, onSay, onMissing }: MySpendingProps) {
  const { book, setBook, trouble } = useBook(stamp);
  const [project, setProject] = useState<string | null>(null);
  const [measure, setMeasure] = useState<Measure>('usd');
  const [cut, setCut] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [fee, setFee] = useState<Program | null>(null);
  const now = useMemo(() => (book ? spendingOf(book, { days, project }) : null), [book, days, project]);
  const orders = useMemo(() => (book ? ordersOf(book) : null), [book]);
  const words = now ? boundWords(now) : null;
  useEffect(() => {
    onSay(words);
    return () => onSay(null);
  }, [onSay, words]);
  useEffect(() => {
    onTake(book && now && now.rows.length > 0 ? async () => myReport(book, now, (await api.spendingWork()).work, project) : null);
    return () => onTake(null);
  }, [onTake, book, now, project]);
  const missing = now?.money.programs.find((p) => p.work > 0 && p.month === null) ?? null;
  useEffect(() => {
    onMissing(missing && (() => setFee(missing)));
    return () => onMissing(null);
  }, [onMissing, missing]);
  const choose = useCallback((name: string) => (setAt(null), setProject((was) => (was === name ? null : name))), []);

  if (!book || !now || !orders) return trouble ? <p className={styles.error}>{trouble}</p> : <CtbLoadingState label={t('Counting the spend…', 'Считаю расход…')} />;
  if (orders.projects.length === 0) {
    return <CtbEmptyState icon="coins" title={t('No spend yet', 'Расхода пока нет')} description={t('"Count again" reads the sessions of Claude Code, Codex and opencode on this computer.', '"Пересчитать" прочитает сессии Claude Code, Codex и opencode на этом компьютере.')} />;
  }
  const by = spending(measure);
  const titleOf = (model: string) => book.titles[model] ?? model;
  const { step, buckets } = now;
  const about = project ?? '';

  const cutsOf = (): ChartCut[] => {
    const single = (id: Measure, title: string, values: readonly number[]): ChartCut[] => [{ id, title: '', series: [{ id, title, paint: toneOf(1), values }] }];
    if (measure === 'accepted') return single('accepted', t('Accepted by a person', 'Принял человек'), buckets.map((b) => b.accepted));
    if (measure === 'usual') return single('usual', t('Half of the tasks cost less', 'Половина задач дешевле'), buckets.map((b) => b.usual ?? 0));
    const on = new Map(buckets.map((b, i) => [b.start, i]));
    const startOf = (day: string) => [...on.keys()].filter((start) => start <= day).at(-1) ?? '';
    const starts = new Map(now.rows.map((r) => [r.day, startOf(r.day)]));
    const valuesFor = (list: readonly Row[]): number[] => {
      const values = buckets.map(() => 0);
      for (const g of groupBy(list, (r) => starts.get(r.day) ?? '')) values[on.get(g.id) ?? 0] = valuesOf(g.now)[measure] ?? 0;
      return values;
    };
    const divided = (id: string, title: string, idOf: (r: Row) => string, order: readonly string[], nameOf: (x: string) => string, paint: (x: string) => string): ChartCut => ({
      id,
      title,
      series: order.flatMap((x) => {
        const values = valuesFor(now.rows.filter((r) => idOf(r) === x));
        return values.some((v) => v > 0) ? [{ id: x, title: nameOf(x), paint: paint(x), values }] : [];
      }),
    });
    /** Those with a colour, each by itself, and the others together. */
    const coloured = (id: string, title: string, idOf: (r: Row) => string, order: readonly string[], nameOf: (x: string) => string): ChartCut => {
      const own = order.slice(0, COLOURS);
      return divided(id, title, (r) => (own.includes(idOf(r)) ? idOf(r) : ''), [...own, ''], (x) => (x === '' ? t('The rest', 'Остальные') : nameOf(x)), (x) => toneOf(x === '' ? null : colourIn(order, x)));
    };
    const place = new Map(now.tasks.map((x) => [`${x.project} ${x.card.id}`, x.fate]));
    return [
      ...(project === null && orders.projects.length > 1 ? [coloured('project', t('Projects', 'Проекты'), (r) => r.project, orders.projects, (x) => x)] : []),
      coloured('model', t('Models', 'Модели'), (r) => r.model, orders.models, titleOf),
      ...(orders.programs.length > 1 ? [coloured('program', t('Programs', 'Программы'), (r) => r.harness, orders.programs, harnessTitle)] : []),
      ...(now.total.api > 0 && now.total.api < now.total.usd ? [divided('paid', t('Payment', 'Оплата'), (r) => r.billing, ['subscription', 'api'], (x) => PAID[x as 'api'].title(), (x) => PAID[x as 'api'].paint)] : []),
      divided('fate', t('Results', 'Результат'), (r) => (r.card === null ? 'outside' : (place.get(`${r.project} ${r.card}`) ?? fateOf(null))), FATES, (x) => FATE[x as Fate].title(), (x) => FATE[x as Fate].paint),
    ].filter((x) => x.series.length > 0);
  };

  const [usd, subscription, apiColumn, tokens] = moneyColumns();
  const accepted: Column = { id: 'accepted', title: t('Accepted', 'Принято'), wide: 58, say: String, adds: true };
  const share: Column = { id: 'share', title: t('Share', 'Доля'), wide: 44 };
  const lineOf = (id: string, title: string, sums: Sums, colour: number | null): TableLine => ({
    id,
    lead: <Badge letter={letter(title)} paint={paintOf(colour)} />,
    title,
    values: { ...valuesOf(sums), ...unpriced(sums), share: percent(sums.usd, now.total.usd) },
    ...lengthOf(sums, by),
    paint: toneOf(colour),
  });
  /** Prices are never made up: work of a model without one is not in the sums, and that is said. */
  const unpriced = (sums: Sums) => (sums.usd === 0 && sums.tokens > 0 ? { usd: t('no price', 'нет цены') } : {});
  const together = { ...valuesOf(now.total), share: null };

  const projects = now.projects.map((p): TableLine => ({
    ...lineOf(p.name, p.name, p.now, colourIn(orders.projects, p.name)),
    values: { ...valuesOf(p.now), ...unpriced(p.now), accepted: p.accepted, change: changeOf(p.now.usd, p.was?.usd) },
    chosen: p.name === project,
    open: () => choose(p.name),
  }));
  const tasks = now.tasks.map((x): TableLine => ({
    ...lineOf(`${x.project} ${x.card.id}`, x.card.title || x.card.id, x.now, colourIn(orders.projects, x.project)),
    lead: <FateBadge fate={x.fate} />,
    values: { ...valuesOf(x.now), ...unpriced(x.now), project: x.project, model: titleOf(x.model), whole: x.card.usd },
    hint: [x.card.title, x.card.id, x.project, FATE[x.fate].title()].filter(Boolean).join(', '),
    ...(x.card.place === null ? {} : { open: () => onCard(x.project, x.card.id) }),
  }));
  const group = (idOf: (r: Row) => string, order: readonly string[], nameOf: (x: string) => string) => groupBy(now.rows, idOf).map((g) => lineOf(g.id, nameOf(g.id), g.now, colourIn(order, g.id)));
  const fates = FATES.flatMap((id): TableLine[] => {
    const list = now.tasks.filter((x) => x.fate === id);
    const sums = id === 'outside' ? groupBy(now.rows.filter((r) => r.card === null), () => '')[0]?.now : groupBy(list.map((x) => ({ api_usd: x.now.usd, billing: 'subscription' as const, tokens: x.now.tokens })), () => '')[0]?.now;
    if (!sums || sums.tokens === 0) return [];
    const real = id === 'outside' ? sums : { ...sums, api: list.reduce((n, x) => n + x.now.api, 0) };
    return [{ ...lineOf(id, FATE[id].title(), real, null), lead: <FateBadge fate={id} />, paint: FATE[id].paint, values: { ...valuesOf(real), cards: list.length, share: percent(real.usd, now.total.usd) } }];
  });

  const { programs, real } = now.money;
  const money: TableLine[] = programs.map((p) => {
    const [title, colour] = [harnessTitle(p.harness), colourIn(orders.programs, p.harness)];
    return {
      id: p.harness,
      lead: <Badge letter={letter(title)} paint={paintOf(colour)} />,
      title,
      values: { paid: p.fee === null ? t('write it down', 'вписать') : p.fee + p.api, fee: p.fee, api: p.api, work: p.work, times: p.fee ? p.work / p.fee : null },
      size: 0,
      paint: toneOf(colour),
      hint: t(`${title}: write down what the subscription costs`, `${title}: вписать цену подписки`),
      open: () => setFee(p),
    };
  });
  if (now.money.outside > 0)
    money.push({
      id: 'outside',
      lead: <Badge icon="layers" paint={paintOf(null)} />,
      title: t('Outside the projects', 'Вне проектов'),
      values: { paid: now.money.outside, fee: now.money.outside, api: null, work: null, times: null },
      size: 0,
      paint: toneOf(null),
      hint: t('The part of the subscriptions that went to work outside the projects of the board. Of that work only the tokens are known, so they divide the price', 'Часть подписок, которая ушла на работу вне проектов доски. О ней известны только токены, поэтому цена делится по ним'),
    });
  const { price } = now;
  const priceLine = (id: string, title: string, usdNow: number | string | null, hint: string, fate?: Fate): TableLine => ({
    id,
    lead: fate ? <FateBadge fate={fate} /> : <Badge icon="coins" paint={paintOf(1)} />,
    title,
    values: { usd: usdNow },
    size: 0,
    paint: toneOf(1),
    hint,
  });
  const prices: TableLine[] = [
    priceLine('each', t('Spend for one accepted', 'Расход на одну принятую'), price.each ?? '-', price.each === null ? t(`Fewer than ${FEW} accepted in this time: the number would say nothing`, `За это время принято меньше ${FEW}: число ничего бы не сказало`) : t(`All the spend of this time divided by ${price.accepted} accepted`, `Весь расход за это время на ${price.accepted} принятых`)),
    priceLine('waiting', t('Spent on those waiting', 'Ушло на ждущие приёмки'), price.waiting, t('Spent in this time on tasks that stand in Verify', 'Потрачено за это время на задачи, которые стоят в Verify'), 'waiting'),
    priceLine('open', t('Spent on those in work', 'Ушло на те, что в работе'), price.open, t('Spent in this time on tasks that are not finished', 'Потрачено за это время на незаконченные задачи'), 'open'),
    priceLine('mean', t('An accepted task, mean', 'Принятая задача, средняя'), price.mean, t('What the accepted tasks themselves have cost since their first day', 'Сколько стоили сами принятые задачи с первого дня'), 'accepted'),
    priceLine('usual', t('An accepted task, median', 'Принятая задача, медиана'), price.usual, t('Half of the accepted tasks cost less, half cost more', 'Половина принятых задач обошлась дешевле, половина дороже'), 'accepted'),
  ];
  const ago = days === null ? '' : t(`in the ${days} days before`, `за ${count(days, ['', ''], ['день', 'дня', 'дней'])} до этого`);

  return (
    <Read.Provider value={{ at, setAt, nameOf: (n) => bucketName(step, buckets[n]?.start ?? '') }}>
      {trouble ? <p className={styles.error}>{trouble}</p> : null}
      {book.unread.map((x) => (
        <p key={x.name} className={styles.error}>
          {t(`Not counted, ${x.name}: ${x.why}`, `Не посчитан ${x.name}: ${x.why}`)}
        </p>
      ))}
      <CostsCanvas
        label={t('My costs', 'Мои расходы')}
        sheet={sheet}
        widgets={[
          chart({
            id: 'spent',
            title: t('Spend', 'Расход'),
            about,
            info: <Info title={t('Spend', 'Расход')} info={howPaid()} />,
            undo: project === null ? undefined : <CtbIconButton icon="close" label={t('Count all the projects again', 'Снова считать все проекты')} onPress={() => setProject(null)} />,
            metrics: metricsOf(now.total, (n) => buckets[n] ?? { usd: 0, api: 0, tokens: 0 }, now.before, ago),
            metric: measure,
            onMetric: (id) => setMeasure(id as Measure),
            span: periodTitle(days),
            cuts: cutsOf(),
            chosen: cut,
            onCut: setCut,
            say: sayOf(measure),
            under: (n) => bucketShort(step, buckets[n]?.start ?? ''),
          }),
          table({
            id: 'money',
            title: t('Paid', 'Деньгами'),
            info: <Info title={t('Paid', 'Деньгами')} info={howPaid()} />,
            about: real === null ? '' : formatUsdShort(real),
            head: t('Program', 'Программа'),
            columns: [
              { id: 'paid', title: t('Paid', 'Всего'), wide: 74, say: formatUsdShort, adds: true, hint: t('The price of the subscription and the calculated API cost', 'Цена подписки и расчёт по API вместе') },
              { id: 'fee', title: t('Subscription price', 'Цена подписки'), wide: 104, say: formatUsdShort, adds: true, hint: t('The part of the month that falls into this time, divided by the tokens between the projects and the rest of the work', 'Часть месяца, которая приходится на это время. Между проектами и остальной работой делится по токенам') },
              { id: 'api', title: PAID.api.title(), wide: 100, say: formatUsdShort, adds: true, hint: howPaid()[0]?.text ?? '' },
              { id: 'work', title: t('Estimate of work', 'Оценка работы'), wide: 96, say: formatUsdShort, adds: true, rank: 1, hint: `${PAID.subscription.title()}. ${howPaid()[1]?.text ?? ''}` },
              { id: 'times', title: t('Return', 'Отдача'), wide: 52, rank: 2, say: (n) => `x${n.toLocaleString(locale(), { maximumFractionDigits: 1 })}`, hint: t('How many times dearer the same work would be through the API', 'Во сколько раз та же работа дороже по API') },
            ],
            by: 'paid',
            lines: money,
            total: real === null ? undefined : { paid: real, fee: programs.reduce((n, p) => n + (p.fee ?? 0) + p.outside, 0), api: programs.reduce((n, p) => n + p.api, 0), work: programs.reduce((n, p) => n + p.work, 0) },
          }),
          table({ id: 'price', title: t('An accepted task', 'Принятая задача'), about: [about, t(`${price.accepted} accepted`, `принято ${price.accepted}`)].filter(Boolean).join(', '), head: t('What', 'Что'), columns: [{ id: 'usd', title: t('Dollars', 'Доллары'), wide: 70, say: formatUsdShort }], by: 'kept', lines: prices }),
          table({ id: 'projects', title: t('Projects', 'Проекты'), head: t('Project', 'Проект'), columns: [usd, subscription, apiColumn, tokens, accepted, changeColumn()], by: measure === 'accepted' ? 'accepted' : by, lines: projects, total: project === null ? together : undefined }),
          table({ id: 'tasks', title: t('Tasks', 'Задачи'), about, head: t('Task', 'Задача'), columns: [usd, tokens, { id: 'project', title: t('Project', 'Проект'), wide: 92 }, { id: 'model', title: t('Model', 'Модель'), wide: 122, rank: 1 }, { id: 'whole', title: t('Since the start', 'С начала'), wide: 70, rank: 2, say: formatUsdShort, hint: t('What it has cost since its first day', 'Сколько она стоила с первого дня') }, subscription, apiColumn], by, lines: tasks, empty: t('No task had spend in this time.', 'За это время на задачи ничего не ушло.') }),
          table({ id: 'models', title: t('Models', 'Модели'), about, head: t('Model', 'Модель'), columns: [usd, tokens, share, subscription, apiColumn], by, lines: group((r) => r.model, orders.models, titleOf), total: together }),
          table({ id: 'programs', title: t('Programs', 'Программы'), about, head: t('Program', 'Программа'), columns: [usd, tokens, share, subscription, apiColumn], by, lines: group((r) => r.harness, orders.programs, harnessTitle), total: together }),
          table({ id: 'fates', title: t('What came of it', 'Что из этого вышло'), about, head: t('Result', 'Результат'), columns: [usd, { id: 'cards', title: t('Tasks', 'Задачи'), wide: 56, say: String, adds: true }, share, tokens, subscription, apiColumn], by, lines: fates, total: together }),
        ]}
      />
      {fee ? (
        <SubscriptionPrices
          programs={programs.filter((p) => p.harness === fee.harness || p.work > 0 || p.history.length > 0).map((p) => ({ id: p.harness, title: harnessTitle(p.harness), month: p.month, past: p.history.map((x) => ({ since: x.since, month: x.value })) }))}
          about={t('For what you pay by subscription: all the subscriptions to a program together, for all the projects. From that day its work is an estimate and not an expense, unless the log of the agent says otherwise. If there is no subscription any more, write 0.', 'За что вы платите подпиской: все подписки на программу вместе, на все проекты. С этого дня её работа считается оценкой, а не расходом, если журнал агента не говорит иного. Если подписки больше нет, поставьте 0.')}
          today={book.today}
          onSave={async (harness, month, since) => setBook((await api.setSubscription(harness as HarnessId, month, since)).spending)}
          onClose={() => setFee(null)}
        />
      ) : null}
    </Read.Provider>
  );
}
