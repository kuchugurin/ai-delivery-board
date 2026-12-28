// "My costs" as a report that is taken away as a file (export/report.ts): the same numbers as on the sheet, for the same time and the same project.
import { harnessTitle } from '../domain/economics';
import { FEW, groupBy } from '../domain/spending';
import type { Book, BookWork, Row, Spending, Sums } from '../domain/spending';
import { fileName } from '../export/report';
import type { Cell, Column, Table } from '../export/report';
import { PAID_WORDS, workTable } from '../export/work';
import type { WorkLine } from '../export/work';
import { t } from '../i18n';
import { FATE } from './CostsTiles';
import type { Taken } from './formats';
import { boundWords } from './words';
import { bucketName, bucketShort } from './scale';

/** On paper there is room for the first of them. */
const PRINTED = 30;

/** What a subscription also paid for: it is in no line of the work, so it is said apart. */
export const outsideLine = (usd: number): { id: string; title: string; kind: 'usd'; value: number }[] => (usd > 0 ? [{ id: 'outside', title: t('Subscription, outside the projects', 'Подписка вне проектов'), kind: 'usd', value: usd }] : []);

/** The lines of the sheet, each with its part of what the subscription has cost the projects. */
export function myLines(book: Book, now: Spending, work: readonly BookWork[], project: string | null): WorkLine[] {
  const cards = new Map(book.projects.flatMap((p) => p.cards.map((c) => [`${p.name} ${c.id}`, c.title] as const)));
  const rates = new Map(now.money.programs.map((p) => [p.harness, p.fee === null ? null : p.work > 0 ? p.fee / p.work : 0]));
  return work
    .filter((x) => x.day >= now.from && x.day <= now.to && (project === null || x.project === project))
    .map((x): WorkLine => {
      const usd = x.hole && x.api_usd === 0 ? null : x.api_usd;
      const rate = rates.get(x.harness) ?? null;
      return {
        day: x.day, project: x.project, team: null, person: null, task: x.card, title: x.card === null ? null : (cards.get(`${x.project} ${x.card}`) ?? null),
        program: harnessTitle(x.harness), model: x.model, model_title: book.titles[x.model] ?? x.model, billing: x.billing, tokens: x.kinds, price: x.price,
        usd, real: usd === null ? null : x.billing === 'api' ? usd : rate === null ? null : usd * rate,
      };
    });
}

export function myReport(book: Book, now: Spending, work: readonly BookWork[], project: string | null): Taken {
  const lines = myLines(book, now, work, project);
  const place = project ?? t('All the projects', 'Все проекты');
  const usd: Column = { id: 'usd', title: t('All the work', 'Вся работа'), kind: 'usd', print: true };
  const subscription: Column = { id: 'subscription', title: PAID_WORDS.subscription(), kind: 'usd', print: true };
  const api: Column = { id: 'api', title: PAID_WORDS.api(), kind: 'usd', print: true };
  const tokens: Column = { id: 'tokens', title: t('Tokens', 'Токены'), kind: 'count', print: true };
  const money = [usd, subscription, api, tokens];
  const cells = (x: Sums): Cell[] => [x.usd, x.usd - x.api, x.api, x.tokens];
  const named = (title: string): Column => ({ id: 'name', title, kind: 'text', print: true });
  const together = t('Together', 'Вместе');
  const share: Column = { id: 'share', title: t('Share', 'Доля'), kind: 'part' };
  const part = (x: Sums): Cell => (now.total.usd > 0 ? x.usd / now.total.usd : null);
  const groups = (id: string, title: string, head: string, idOf: (r: Row) => string, nameOf: (x: string) => string): Table => ({
    id, title, columns: [named(head), ...money, share], rows: groupBy(now.rows, idOf).map((g) => [nameOf(g.id), ...cells(g.now), part(g.now)]), total: [together, ...cells(now.total), null], print: PRINTED,
  });
  const programs = now.money.programs;
  const allFees = programs.some((p) => p.fee === null) ? null : programs.reduce((n, p) => n + (p.fee ?? 0) + p.outside, 0);
  const accepted: Column = { id: 'accepted', title: t('Accepted', 'Принято'), kind: 'count', print: true };
  const outside = groupBy(now.rows.filter((r) => r.card === null), () => '')[0]?.now;

  const tables: Table[] = [
    ...(project === null
      ? [{
          id: 'projects', title: t('Projects', 'Проекты'), columns: [named(t('Project', 'Проект')), ...money, share, accepted],
          rows: now.projects.map((p) => [p.name, ...cells(p.now), part(p.now), p.accepted]), total: [together, ...cells(now.total), null, now.total.accepted], print: PRINTED,
        }]
      : []),
    ...(project === null && programs.length > 0
      ? [{
          id: 'money', title: t('In money', 'Деньгами'),
          columns: [
            named(t('Program', 'Программа')), { id: 'paid', title: t('Total', 'Всего'), kind: 'usd' as const, print: true as const }, { id: 'fee', title: t('Subscription price', 'Цена подписки'), kind: 'usd' as const, print: true as const },
            { id: 'api', title: PAID_WORDS.api(), kind: 'usd' as const, print: true as const }, { id: 'work', title: PAID_WORDS.subscription(), kind: 'usd' as const, print: true as const }, { id: 'month', title: t('A month now', 'В месяц сейчас'), kind: 'usd' as const },
          ],
          rows: [
            ...programs.map((p) => [harnessTitle(p.harness), p.fee === null ? null : p.fee + p.api, p.fee, p.api, p.work, p.month]),
            ...(now.money.outside > 0 ? [[t('Outside the projects', 'Вне проектов'), now.money.outside, now.money.outside, null, null, null]] : []),
          ],
          total: [together, now.money.real, allFees, programs.reduce((n, p) => n + p.api, 0), programs.reduce((n, p) => n + p.work, 0), null], print: PRINTED,
        }]
      : []),
    groups('models', t('Models', 'Модели'), t('Model', 'Модель'), (r) => r.model, (x) => book.titles[x] ?? x),
    groups('programs', t('Programs', 'Программы'), t('Program', 'Программа'), (r) => r.harness, harnessTitle),
    {
      id: 'tasks', title: t('Tasks', 'Задачи'),
      columns: [
        { id: 'id', title: t('Card', 'Карточка'), kind: 'text', print: true }, named(t('Task', 'Задача')), { id: 'project', title: t('Project', 'Проект'), kind: 'text', print: true }, { id: 'result', title: t('Result', 'Результат'), kind: 'text', print: true },
        usd, { id: subscription.id, title: subscription.title, kind: 'usd' }, { id: api.id, title: api.title, kind: 'usd' }, tokens,
        { id: 'whole', title: t('Since its first day', 'За всё время'), kind: 'usd', print: true }, { id: 'model', title: t('Model', 'Модель'), kind: 'text' }, { id: 'day', title: t('Accepted on', 'Принята'), kind: 'day' },
      ],
      rows: [
        ...now.tasks.map((x) => [x.card.id, x.card.title, x.project, FATE[x.fate].title(), ...cells(x.now), x.card.usd, book.titles[x.model] ?? x.model, x.card.accepted]),
        ...(outside ? [[null, FATE.outside.title(), project, null, ...cells(outside), null, null, null]] : []),
      ],
      total: [null, together, null, null, ...cells(now.total), null, null, null], print: PRINTED,
    },
    {
      id: 'periods', title: { day: t('Days', 'Дни'), week: t('Weeks', 'Недели'), month: t('Months', 'Месяцы') }[now.step],
      columns: [{ id: 'start', title: t('From', 'Начало'), kind: 'day' }, named(t('Time', 'Период')), ...money, accepted],
      rows: now.buckets.map((b) => [b.start, bucketName(now.step, b.start), ...cells(b), b.accepted]), total: [null, together, ...cells(now.total), now.total.accepted],
    },
  ];

  const { price } = now;
  const bound = boundWords(now);
  // Of one project it is its part, and only if every line of it is known.
  const real = project === null ? now.money.real && now.money.real - now.money.outside : lines.some((x) => x.real === null) ? null : lines.reduce((n, x) => n + (x.real ?? 0), 0);
  return {
    account: { id: 'this-computer', name: t('This computer', 'Этот компьютер') },
    lines,
    report: {
      name: fileName('onmyok', project ?? '', now.from, now.to),
      title: t('Costs of the work of agents', 'Расходы на работу агентов'),
      place,
      from: now.from,
      to: now.to,
      summary: [
        { id: 'usd', title: t('All the work', 'Вся работа'), kind: 'usd', value: now.total.usd },
        { id: 'subscription', title: PAID_WORDS.subscription(), kind: 'usd', value: now.total.usd - now.total.api },
        { id: 'api', title: PAID_WORDS.api(), kind: 'usd', value: now.total.api },
        { id: 'real', title: t('In money', 'Деньгами'), kind: 'usd', value: real },
        ...(project === null ? outsideLine(now.money.outside) : []),
        { id: 'tokens', title: t('Tokens', 'Токены'), kind: 'count', value: now.total.tokens },
        { id: 'accepted', title: t('Tasks accepted', 'Принято задач'), kind: 'count', value: price.accepted },
        { id: 'each', title: t('Spend for one accepted', 'Расход на одну принятую'), kind: 'usd', value: price.each },
        { id: 'usual', title: t('Usual price', 'Обычная цена'), kind: 'usd', value: price.usual },
        { id: 'waiting', title: t('Spent on those waiting', 'Ушло на ждущие приёмки'), kind: 'usd', value: price.waiting },
        { id: 'open', title: t('Spent on those in progress', 'Ушло на те, что в работе'), kind: 'usd', value: price.open },
      ],
      bars: now.buckets.map((b) => ({ title: bucketShort(now.step, b.start), subscription: b.usd - b.api, api: b.api })),
      notes: [
        ...notesOfMoney(),
        t(`Spend for one accepted is all the spend of this time divided by the tasks accepted in it. Of fewer than ${FEW} it is not said.`, `Расход на одну принятую - это весь расход за период, делённый на задачи, принятые в нём. Если их меньше ${FEW}, стоит прочерк.`),
        ...(bound === null ? [] : [`${bound}.`]),
        ...book.unread.map((x) => t(`Not counted, ${x.name}: ${x.why}`, `Не посчитан ${x.name}: ${x.why}`)),
      ],
      tables,
      work: workTable(lines, false),
    },
  };
}
export const notesOfMoney = (): string[] => [
  t('Calculated API cost: tokens by the price of their day. It is not compared with invoices.', 'Расчёт по API: токены по цене своего дня. Со счетами не сверено.'),
  t('Estimate of work by subscription: what the same work would cost through the API. It is not an expense.', 'Оценка работы по подписке: сколько та же работа стоила бы по API. Это не расход.'),
  t('In money: the calculated API cost and the price of the subscription. A dash: some price of a subscription was not written down.', 'Деньгами: расчёт по API и цена подписки. Прочерк: цена какой-то подписки не вписана.'),
];
