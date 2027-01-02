// The demo: made-up projects `shop` and `billing`, so that one can look around without pointing the board at projects of one's own.
// `npm run demo` in a clone, `npx ai-delivery-board demo` without one. Delete its folder to start over.
//
// The cards are the same in both languages, word beside word. Each language has a folder of its own, so whatever was tried in one stays there.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCHEMA, localIso } from '../src/domain/board.ts';
import type { Board, Card, ShelvedCard, StageId, StageMove, Timeline } from '../src/domain/board.ts';
import { forecastToSave } from '../src/domain/economics.ts';
import type { EconomicsConfig, UsageLedger, UsageSession } from '../src/domain/economics.ts';
import { DEFAULT_LANG, langOfHeader } from '../src/i18n/index.ts';
import type { Lang } from '../src/i18n/index.ts';
import { appendActivity } from './activity.ts';
import type { ActivityFacts, AgentIdentity } from './activity.ts';
import { BoardDb } from './db.ts';
import { HandOvers } from './hand-overs.ts';
import { shipped } from './home.ts';
import { Prices } from './prices.ts';

/** The language of this computer, as far as the board speaks it. */
export const langHere = (locale = Intl.DateTimeFormat().resolvedOptions().locale): Lang => langOfHeader(locale);
export const demoFolder = (lang: Lang): string => (lang === DEFAULT_LANG ? 'demo' : `demo-${lang}`);

/** One of the two: the demo is made before anybody has asked for a page, so the language is not that of a request. */
type Say = (en: string, ru: string) => string;
const SECTIONS = { Account: 'Кабинет', Catalog: 'Каталог', Checkout: 'Заказ', Delivery: 'Доставка', Documents: 'Документы', Payments: 'Платежи', Storefront: 'Витрина' } as const;
type Section = keyof typeof SECTIONS;

/** The demo is always about the last days: `days` ago at `time`. */
const ago = (days: number, time = '10:00'): string => {
  const d = new Date(Date.now() - days * 86_400_000);
  const [h = 0, m = 0] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return localIso(d);
};
const at = ago(9);
/** The same as a day, ahead of today or behind it. */
const day = (ahead: number): string => ago(-ahead).slice(0, 10);

const cardIn = (t: Say) => (n: number, section: Section, title: string, stage: StageId, extra: Partial<Card> = {}): Card => ({
  id: `K-${String(n).padStart(3, '0')}`,
  title,
  track: 'small',
  data_class: 'internal',
  criteria: [{ text: t('Works on a phone', 'Работает на телефоне'), done: stage === 'release' }],
  docs: `docs/pdlc/K-${String(n).padStart(3, '0')}/`,
  ok_owner: t('Anna', 'Анна'),
  date: at.slice(0, 10),
  stage,
  state: '',
  next: '',
  section: t(section, SECTIONS[section]),
  record: '',
  source: null,
  created_at: at,
  updated_at: at,
  history: [],
  ...extra,
});

/** Handed over the day before, accepted `days` ago; the work began two days earlier, or as it is said. */
const accepted = (days: number, began = days + 3): StageMove[] => [
  { at: ago(began, '14:00'), from: 'plan', to: 'build' },
  { at: ago(days + 1, '17:30'), from: 'build', to: 'verify' },
  { at: ago(days, '16:00'), from: 'verify', to: 'release' },
];

const boardsIn = (t: Say, card = cardIn(t)) => ({
  shop: [
    card(1, 'Checkout', t('Gift cards', 'Подарочные карты'), 'inbox', { criteria: [], state: t('An idea from support', 'Идея от поддержки') }),
    card(2, 'Catalog', t('Search by photo', 'Поиск по фото'), 'discovery', { track: 'full', milestone: 'M-3', history: [{ at: ago(9, '10:30'), from: 'inbox', to: 'discovery' }] }),
    card(3, 'Account', t('Order history export', 'Выгрузка истории заказов'), 'plan', {
      track: 'full',
      data_class: 'personal',
      next: t('Choose the format of the file', 'Выбрать формат файла'),
      questions: [
        {
          id: 1,
          text: t('How far back does the export go?', 'За какой срок выгружать заказы?'),
          options: [t('The last 12 months: enough for a tax return', 'За последние 12 месяцев: для налоговой хватает'), t('All orders: the file may be large', 'Все заказы: файл может быть большим')],
          advice: 1,
          at: ago(3, '14:10'),
          asked_by: 'Claude Code',
          closed_at: ago(3, '15:00'),
          answer: t('The last 12 months: enough for a tax return', 'За последние 12 месяцев: для налоговой хватает'),
          answered_by: null,
        },
      ],
    }),
    // The other one to try: an agent has come to a choice that is not its own to make.
    card(4, 'Catalog', t('Faster product page', 'Быстрая страница товара'), 'build', {
      milestone: 'M-3',
      history: [
        { at: ago(6, '10:20'), from: 'inbox', to: 'plan' },
        { at: ago(1, '12:41'), from: 'plan', to: 'build' },
      ],
      state: t('Images are lazy, fonts are next', 'Фото грузятся при прокрутке, на очереди шрифты'),
      next: t('Your choice of the fonts, then the measurement', 'Вам: решить про шрифт, потом агент замерит скорость'),
      questions: [
        {
          id: 1,
          text: t('The brand font takes 0.9 seconds of the 2.4. What do we do with it?', 'Фирменный шрифт занимает 0,9 секунды из 2,4. Что с ним делать?'),
          options: [
            t('Show the text at once in a system font, then swap: the page jumps a little', 'Сразу показать текст обычным шрифтом, потом заменить: страница слегка дёрнется'),
            t('Keep the brand font in headings only: about 0.6 seconds faster', 'Оставить фирменный шрифт только в заголовках: быстрее примерно на 0,6 секунды'),
            t('Leave it as it is and speed up the rest', 'Оставить как есть и ускорять остальное'),
          ],
          advice: 2,
          at: ago(1, '12:55'),
          asked_by: 'Codex',
        },
      ],
    }),
    card(5, 'Checkout', t('Checkout without an account', 'Заказ без регистрации'), 'verify', {
      milestone: 'M-2',
      history: [
        { at: ago(4, '16:20'), from: 'build', to: 'verify' },
        { at: ago(4, '18:05'), from: 'verify', to: 'build', reason: t('The email is still in the order after delivery', 'После доставки почта осталась в заказе') },
        {
          at: ago(1, '12:21'),
          from: 'build',
          to: 'verify',
          own_decisions: [
            t('The email is deleted by a nightly job, not at once: up to 24 hours after delivery', 'Почту удаляет ночная задача, а не сразу: до 24 часов после доставки'),
            t('A guest order cannot be moved to an account later: left out', 'Перенести гостевой заказ в кабинет потом нельзя: этого не делал'),
          ],
        },
      ],
      track: 'full',
      criteria: [
        { text: t('An order goes through without an account', 'Заказ проходит без регистрации'), done: true, result: t('12 of 12 test orders', '12 из 12 тестовых заказов'), checked_by: 'Claude Code' },
        { text: t('The email is not stored after delivery', 'Почта не хранится после доставки'), done: false },
      ],
      next: t('Check the second criterion', 'Проверить второй критерий'),
      record: t(
        '**What it is.** A guest can buy without signing up.\n\n**How to check** · http://127.0.0.1:3000/checkout\n1. Put an item in the cart and check out\n   → the order page opens without a sign-in\n\n```commit\nfeat(checkout): K-005 guest checkout\n```',
        '**Что это.** Гость покупает, не регистрируясь.\n\n**Как проверить** · http://127.0.0.1:3000/checkout\n1. Положите товар в корзину и оформите заказ\n   → страница заказа откроется без входа\n\n```commit\nfeat(checkout): K-005 заказ без регистрации\n```',
      ),
    }),
    card(6, 'Storefront', t('New footer', 'Новый подвал сайта'), 'release', { track: 'trivial', criteria: [{ text: t('Links open', 'Ссылки открываются'), done: true }], history: accepted(8, 9) }),
    card(7, 'Delivery', t('Pick-up points on the map', 'Пункты выдачи на карте'), 'inbox'),
    card(8, 'Catalog', t('Compare two products', 'Сравнение двух товаров'), 'inbox', { milestone: 'M-3' }),
    card(9, 'Storefront', t('Dark theme', 'Тёмная тема'), 'design', { track: 'full' }),
    // The one to try: the tests are green, and what was asked for is not there. Open it, read the results, send it back with a reason.
    card(10, 'Checkout', t('One-step payment', 'Оплата в один шаг'), 'verify', {
      milestone: 'M-2',
      state: t('All 412 tests pass', 'Все 412 тестов проходят'),
      next: t('Your decision: the check of the other agent has failed', 'Вам решать: проверка другого агента не прошла'),
      history: [
        { at: ago(2, '09:40'), from: 'plan', to: 'build' },
        { at: ago(1, '17:15'), from: 'build', to: 'verify', own_decisions: [t('The email goes out together with the payment: if the mail server is slow, nobody sends it again', 'Письмо уходит вместе с оплатой: если почтовый сервер не ответил, повторно его никто не шлёт')] },
      ],
      criteria: [
        { text: t('A payment goes through in one step', 'Оплата проходит в один шаг'), done: true, result: t('40 of 40 payments', '40 оплат из 40'), checked_by: 'Claude Code' },
        { text: t('An email arrives after every payment', 'Письмо приходит после каждой оплаты'), done: false, failed: true, result: t('40 payments, 38 emails', '40 оплат, 38 писем'), check_by: 'other_agent', checked_by: 'Codex' },
      ],
      record: t(
        '**What it is.** A customer pays in one step and gets an email about it.\n\n**How to check** · http://127.0.0.1:3000/checkout\n1. Pay for an order with the test card\n   → the email arrives within a minute\n\n```commit\nfeat(checkout): K-010 one-step payment\n```',
        '**Что это.** Покупатель платит в один шаг и получает об этом письмо.\n\n**Как проверить** · http://127.0.0.1:3000/checkout\n1. Оплатите заказ тестовой картой\n   → письмо придёт в течение минуты\n\n```commit\nfeat(checkout): K-010 оплата в один шаг\n```',
      ),
    }),
    card(11, 'Account', t('Sign in with a passkey', 'Вход по отпечатку'), 'release', { track: 'full', milestone: 'M-2', history: accepted(6) }),
    card(12, 'Checkout', t('Promo code field', 'Поле для промокода'), 'release', { milestone: 'M-2', history: accepted(1) }),
    // The same way to its end: sent back once, checked again, accepted, and dearer than usual because of that.
    card(13, 'Catalog', t('Filter by size', 'Отбор по размеру'), 'release', {
      milestone: 'M-3',
      criteria: [{ text: t('The filter works in every category', 'Отбор работает в каждом разделе'), done: true, result: t('14 of 14', '14 из 14'), check_by: 'other_agent', checked_by: 'Codex' }],
      history: [
        { at: ago(5, '10:00'), from: 'plan', to: 'build' },
        { at: ago(4, '15:20'), from: 'build', to: 'verify' },
        { at: ago(4, '16:10'), from: 'verify', to: 'build', reason: t('Works in 3 categories of 14', 'Работает в 3 разделах из 14') },
        { at: ago(3, '17:30'), from: 'build', to: 'verify' },
        { at: ago(2, '16:00'), from: 'verify', to: 'release' },
      ],
    }),
  ],
  billing: [card(1, 'Documents', t('Invoices in PDF', 'Счета в PDF'), 'design'), card(2, 'Payments', t('Refund by one button', 'Возврат одной кнопкой'), 'inbox')],
});

/** Accepted earlier and put away. The costs need them: three accepted cards of a size make a forecast, five make an average. */
const earlierIn = (t: Say) => (n: number, days: number, section: Section, title: string, extra: Partial<Card> = {}): ShelvedCard => ({
  ...cardIn(t)(n, section, title, 'release', { date: ago(days + 3).slice(0, 10), created_at: ago(days + 3), history: accepted(days), ...extra }),
  shelf: { at: ago(days - 1, '09:00'), from: 'release', reason: '' },
});
const archivesIn = (t: Say, earlier = earlierIn(t)): Readonly<Record<string, ShelvedCard[]>> => ({
  shop: [
    earlier(14, 12, 'Catalog', t('Sort by price', 'Сортировка по цене'), { milestone: 'M-3' }),
    earlier(15, 14, 'Delivery', t('Courier delivery by the hour', 'Курьер к нужному часу'), { track: 'full', milestone: 'M-1' }),
    earlier(16, 17, 'Account', t('Change the email address', 'Смена адреса почты'), { milestone: 'M-1' }),
    earlier(17, 19, 'Checkout', t('Pay with a saved card', 'Оплата сохранённой картой'), { track: 'full', milestone: 'M-1' }),
    earlier(18, 21, 'Storefront', t('Banner on the first page', 'Баннер на главной'), { milestone: 'M-1' }),
    earlier(19, 24, 'Delivery', t('Track the parcel', 'Где посылка'), { milestone: 'M-1' }),
  ],
});

/**
 * What has to be ready, and by what day: one milestone is reached, one is near and waits for the human, one is far. The cards accepted above give the pace
 * for its forecast. `billing` has none, as a project that does not need dates.
 */
const timelinesIn = (t: Say): Readonly<Record<string, Timeline>> => ({
  shop: {
    next_milestone: 4,
    milestones: [
      { id: 'M-1', title: t('First orders with delivery', 'Первые заказы с доставкой'), due: day(-12), created_at: ago(27), shifts: [], reached: { at: ago(14, '16:10'), on: day(-14) } },
      // The one somebody counts on: it keeps its first date and says why it moved.
      {
        id: 'M-2',
        title: t('Checkout in under a minute', 'Заказ меньше чем за минуту'),
        due: day(5),
        created_at: ago(27),
        pinned: { at: ago(9, '11:00'), first: day(1), cards: 3 },
        shifts: [{ at: ago(5, '11:20'), from: day(1), to: day(5), cause: 'more_work', reason: t('Support asked for a checkout without an account', 'Поддержка попросила заказ без регистрации') }],
      },
      { id: 'M-3', title: t('The right item is easy to find', 'Нужный товар легко найти'), due: day(40), created_at: ago(27), shifts: [] },
    ],
    pauses: [],
  },
});

const boardOf = (cards: Card[], archive: ShelvedCard[] = [], timeline?: Timeline): Board => ({
  schema: SCHEMA, version: 1, next_number: cards.length + archive.length + 1, next_journal: 1, wip: { plan: 3, build: 3 }, cards, archive, trash: [], journal: [], ...(timeline ? { timeline } : {}),
});

// What the agents spent: [card, model, millions of tokens, days ago]. The numbers are made up, like everything here.
const spent: readonly (readonly [card: string | null, model: string, millions: number, days?: number])[] = [
  ['K-011', 'claude-opus-5-6', 42],
  ['K-005', 'claude-opus-5-6', 35],
  ['K-012', 'claude-sonnet-5-6', 11],
  ['K-013', 'claude-opus-5-6', 26],
  ['K-010', 'claude-opus-5-6', 8],
  ['K-004', 'claude-sonnet-5-6', 5],
  ['K-006', 'claude-haiku-5-5', 2],
  [null, 'claude-opus-5-6', 6],
  ['K-014', 'claude-opus-5-6', 9, 13],
  ['K-015', 'claude-opus-5-6', 31, 15],
  ['K-016', 'claude-opus-5-6', 14, 18],
  ['K-017', 'claude-opus-5-6', 38, 20],
  ['K-018', 'claude-sonnet-5-6', 17, 22],
  ['K-019', 'claude-opus-5-6', 12, 25],
];
// The same for the second project, which works through the API and has its own agent.
const spentOnBilling: typeof spent = [
  ['K-001', 'claude-haiku-5-5', 24],
  ['K-001', 'claude-sonnet-5-6', 7],
  [null, 'claude-haiku-5-5', 3],
];
const session = ([id, model, millions, days]: (typeof spent)[number], i: number): UsageSession => {
  const all = millions * 1_000_000;
  const tokens = { input: all * 0.01, cache_write_5m: all * 0.04, cache_write_1h: 0, cache_read: all * 0.94, output: all * 0.01 };
  const day = days ?? 1 + (i % 7);
  return {
    key: `claude-code:demo-${i}`, harness: 'claude-code', session: `demo-${i}`, folder: 'shop', started_at: ago(day, '11:00'), ended_at: ago(day, '12:30'), billing_hint: null,
    parts: [{ card: id, model, messages: 40, tokens, cost_usd: null }],
  };
};

const byToken = (x: UsageSession): UsageSession => ({ ...x, key: x.key.replace('claude-code', 'opencode'), harness: 'opencode', folder: 'billing', billing_hint: 'api' });

const claude = { name: 'Claude Code', model: 'claude-opus-5-6', session: 'demo' };
const codex = { name: 'Codex', model: 'gpt-6-astra', session: 'demo' };
// Who did what, from the oldest to the newest: [days ago, time, agent (null is a human), action, card, more].
const done: readonly (readonly [days: number, time: string, agent: AgentIdentity | null, action: string, card: string, more?: Partial<ActivityFacts>])[] = [
  [2, '10:05', null, 'move', 'K-005', { from: 'plan', to: 'build' }],
  [1, '11:10', claude, 'take', 'K-005'],
  [1, '11:40', claude, 'update', 'K-005', { fields: ['state', 'record'] }],
  [1, '12:20', claude, 'move', 'K-005', { from: 'build', to: 'release', refused: 'human_only' }],
  [1, '12:21', claude, 'move', 'K-005', { from: 'build', to: 'verify' }],
  [1, '12:22', claude, 'leave', 'K-005'],
  [1, '12:40', codex, 'take', 'K-004'],
  [1, '12:41', codex, 'move', 'K-004', { from: 'plan', to: 'build' }],
  [1, '12:55', codex, 'ask', 'K-004'],
  [1, '15:30', claude, 'take', 'K-004', { refused: 'card_taken' }],
  [1, '16:00', null, 'move', 'K-012', { from: 'verify', to: 'release' }],
  [1, '17:15', claude, 'move', 'K-010', { from: 'build', to: 'verify' }],
  [1, '17:16', claude, 'update', 'K-010', { refused: 'other_agent_required' }],
  [1, '17:40', codex, 'update', 'K-010', { fields: ['criteria'] }],
];

/** Makes the demo in `root`, unless it is there from the last time, and returns the settings under which the board shows it. */
export function makeDemo(root: string, lang: Lang = DEFAULT_LANG): Record<string, string> {
  const t: Say = (en, ru) => (lang === 'ru' ? ru : en);
  const [boards, archives, timelines] = [boardsIn(t), archivesIn(t), timelinesIn(t)];
  const example = shipped('config/economics.example.json');
  const prices = JSON.parse(readFileSync(example, 'utf8')) as EconomicsConfig;
  const ledgerOf = (sessions: UsageSession[]): UsageLedger => ({ schema: 1, updated_at: ago(1, '18:00'), sessions });
  const ledger = ledgerOf(spent.map(session));
  // Work that has started keeps the forecast of its first day, made from the other cards.
  for (const c of boards.shop) {
    if (!['build', 'verify', 'release'].includes(c.stage)) continue;
    c.forecast = forecastToSave('shop', boardOf(boards.shop.filter((x) => x !== c), archives.shop), c, ledger, prices, at) ?? undefined;
  }

  for (const [name, cards] of Object.entries(boards)) {
    const file = join(root, name, 'board', 'tasks.json');
    mkdirSync(join(root, name, 'board'), { recursive: true });
    try {
      writeFileSync(file, `${JSON.stringify(boardOf(cards, archives[name], timelines[name]), null, 2)}\n`, { flag: 'wx' });
    } catch (e) {
      // Left from the last demo, with whatever was tried on it.
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      continue;
    }
    writeFileSync(join(root, name, 'board', 'usage.json'), `${JSON.stringify(name === 'shop' ? ledger : ledgerOf(spentOnBilling.map(session).map(byToken)), null, 2)}\n`);
    if (name !== 'shop') continue;
    for (const [days, time, agent, action, id, more] of done) {
      appendActivity(join(root, name), { at: ago(days, time), actor: agent ? 'agent' : 'human', agent, action, card: id, from: null, to: null, fields: [], refused: null, board_version: 1, ...more });
    }
  }
  // What was said when K-005 was handed over: once before it was sent back, and once after.
  const db = new BoardDb(join(root, 'board.db'));
  const handOvers = new HandOvers(db);
  const guest = boards.shop.find((c) => c.id === 'K-005');
  const [first, back, second] = guest?.history ?? [];
  if (guest && first && back && second && handOvers.of('shop', guest).length === 0) {
    const by = { agent: 'Claude Code', model: 'claude-opus-5-6' };
    handOvers.add('shop', guest, {
      ...by, at: first.at, own_decisions: [],
      solution: t('The email is kept with the order, and the order page shows it to the guest.', 'Почта хранится вместе с заказом, и страница заказа показывает её гостю.'), review: t('Nobody has read the code yet.', 'Код ещё никто не читал.'), risks: t('The email is kept with the order.', 'Почта хранится вместе с заказом.'),
    });
    handOvers.settle('shop', guest, 'returned', back.at, back.reason ?? null, 1);
    handOvers.add('shop', guest, {
      ...by, at: second.at, own_decisions: second.own_decisions ?? [],
      solution: t(
        'A guest order keeps the email in the order itself until delivery, and a nightly job deletes it. A separate table of guests was not needed: nothing else is known about them.',
        'Почта гостя лежит в самом заказе до доставки, потом её удаляет ночная задача. Отдельная таблица гостей не понадобилась: больше о них ничего не известно.',
      ),
      review: t(
        'Read by a fresh session: 3 findings. Two fixed (the email stayed in the log; the job skipped cancelled orders), one left: the page has no text for an empty cart, it was so before.',
        'Код читала новая сессия, 3 замечания. Два исправлены (почта оставалась в логе; задача пропускала отменённые заказы), одно осталось: у пустой корзины нет текста, так было и раньше.',
      ),
      risks: t(
        'The email of a guest could stay after delivery. The job deletes it within 24 hours, and a test counts what is left. A stranger could open the order by its number: the link has a random key.',
        'Почта гостя могла остаться после доставки. Задача удаляет её за сутки, а тест считает, сколько осталось. Чужой мог бы открыть заказ по номеру: в ссылке случайный ключ.',
      ),
    });
  }
  const kept = new Prices(db);
  if (kept.subscriptions().length === 0) kept.setSubscription('claude-code', 100, null);
  db.close();
  return {
    KANBAN_PROJECTS_ROOT: root,
    KANBAN_PROJECT_LIST: join(root, 'projects.json'),
    KANBAN_DB: join(root, 'board.db'),
    KANBAN_COPIES: join(root, '.copies'),
    KANBAN_SIGN_IN: join(root, 'sign-in.json'),
    KANBAN_ECONOMICS: example,
  };
}
