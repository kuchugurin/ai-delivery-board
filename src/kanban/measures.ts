// What the costs are counted in. All of it at API prices, the part done by subscription, the part paid by the token, tokens, accepted tasks, the
// price of one. The same six stand on top of a sheet, in the columns of its tables and on its chart. Here is how they are named, said and compared.
import { formatTokens, formatUsdShort } from '../domain/economics';
import { PAID_WORDS } from '../export/work';
import { t } from '../i18n';
import type { Metric } from './CostsChart';
import type { Column } from './CostsTable';
import { toneOf } from './CostsTiles';

export const MEASURES = ['usd', 'subscription', 'api', 'tokens', 'accepted', 'usual'] as const;
export type Measure = (typeof MEASURES)[number];
export interface Spent {
  readonly usd: number;
  /** The part of `usd` paid by the token; the rest was done by subscription. */
  readonly api: number;
  readonly tokens: number;
  readonly accepted?: number;
  readonly usual?: number | null;
}

export const valuesOf = (x: Spent): Record<Measure, number | null> => ({ usd: x.usd, subscription: x.usd - x.api, api: x.api, tokens: x.tokens, accepted: x.accepted ?? null, usual: x.usual ?? null });
export const sayOf = (measure: Measure) => (n: number): string => (measure === 'tokens' ? formatTokens(n) : measure === 'accepted' ? String(n) : formatUsdShort(n));
/** Money and tokens: every table has these. A table that does not know the other two is sorted by dollars. */
export const spending = (measure: Measure): Measure => (measure === 'accepted' || measure === 'usual' ? 'usd' : measure);
/** The length of a line in a table, and the part of it paid by the token. */
export const lengthOf = (x: Spent, measure: Measure) => ({ size: valuesOf(x)[measure] ?? 0, light: measure === 'usd' || measure === 'api' ? x.api : 0 });

export const moneyColumns = (): readonly [Column, Column, Column, Column] => [
  { id: 'usd', title: t('All', 'Всего'), wide: 58, say: formatUsdShort, adds: true },
  { id: 'subscription', title: t('Subscription', 'Подписка'), wide: 82, say: formatUsdShort, adds: true, rank: 2, tone: 'full' },
  { id: 'api', title: 'API', wide: 52, say: formatUsdShort, adds: true, rank: 2, tone: 'light' },
  { id: 'tokens', title: t('Tokens', 'Токены'), wide: 72, say: formatTokens, adds: true, rank: 1 },
];

/** By which part more or less than it was; `null` when there is nothing to compare with, or nothing has changed. */
export const changeOf = (now: number, was: number | undefined): number | null => (was === undefined || was <= 0 || Math.abs(now / was - 1) < 0.005 ? null : now / was - 1);
const signed = (n: number): string => (n >= 10 ? t('10 times', 'в 10 раз') : `${n > 0 ? '+' : '-'}${Math.round(Math.abs(n) * 100)}%`);
export const changeColumn = (): Column => ({ id: 'change', title: t('Change', 'К прошлому'), wide: 76, say: signed, rank: 5 });

/** The change beside a number on top, and the same in words. `ago`: what it is compared with. */
export function changeSaid(now: number | null, was: number | null, ago: string): { readonly note?: string; readonly words: string } {
  const change = now !== null && was !== null && was > 0 ? Math.round((now / was - 1) * 100) : 0;
  if (change === 0) return { words: '' };
  if (change >= 900) return { note: 'x10', words: t(`More than 10 times ${ago}`, `Больше, чем ${ago}, в 10 раз`) };
  return { note: `${change > 0 ? '+' : '-'}${Math.abs(change)}%`, words: change > 0 ? t(`${change}% more than ${ago}`, `На ${change}% больше, чем ${ago}`) : t(`${-change}% less than ${ago}`, `На ${-change}% меньше, чем ${ago}`) };
}

/** The two ways to pay, on a chart. */
export const PAID = {
  subscription: { title: PAID_WORDS.subscription, paint: toneOf(1) },
  api: { title: PAID_WORDS.api, paint: `color-mix(in oklab, ${toneOf(1)} 42%, var(--component-canvas-bg))` },
} as const;

/** The numbers on top. `before`: the same time before this one, called `ago`. */
export function metricsOf(total: Spent, on: (at: number) => Spent, before?: Spent | null, ago = ''): Metric[] {
  const one = (id: Measure, title: string, hint: string, tone?: Metric['tone']): Metric => {
    const [now, was] = [valuesOf(total)[id], before ? valuesOf(before)[id] : null];
    const say = (n: number | null) => (n === null ? '-' : sayOf(id)(n));
    const { note, words } = changeSaid(now, was, ago);
    return {
      id,
      title,
      value: say(now),
      ...(note ? { note } : {}),
      hint: [hint, words].filter(Boolean).join('. '),
      on: (at) => say(valuesOf(on(at))[id]),
      ...(tone ? { tone } : {}),
    };
  };
  return [
    one('usd', t('All the work', 'Вся работа'), t('The calculated API cost and the estimate of work by subscription together', 'Расчёт по API вместе с оценкой работы по подписке')),
    one('subscription', PAID.subscription.title(), t('Not paid by the token: what the same work would cost through the API', 'За токены не платят: сколько эта работа стоила бы по API'), 'full'),
    one('api', PAID.api.title(), t('Paid by the token: the tokens by their price. Not compared with invoices', 'Оплата за токены: токены по их цене. Со счетами не сверено'), 'light'),
    one('tokens', t('Tokens', 'Токены'), t('All of them, those read from the cache too', 'Все, вместе с прочитанными из кэша')),
    one('accepted', t('All accepted', 'Всего принято'), t('Tasks accepted by a person, those without spend too', 'Задачи, которые принял человек, и те, у которых нет расхода')),
    one('usual', t('Median task', 'Медиана задачи'), t('Half of the accepted tasks cost less, half cost more. Of fewer than five it is not counted', 'Половина принятых задач обошлась дешевле, половина дороже. Если их меньше пяти, не считается')),
  ];
}
