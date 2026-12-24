// The work line by line, one shape for the board on a computer and for a server: a day of one model on one task. Pure, with no I/O and no clock.
import { totalTokens } from '../domain/economics.ts';
import type { Billing, Tokens } from '../domain/economics.ts';
import { t } from '../i18n/index.ts';
import type { Table } from './report.ts';

export interface WorkLine {
  readonly day: string;
  readonly project: string;
  /** `null`: not known, or not for the one who asks. */
  readonly team: string | null;
  readonly person: string | null;
  /** K-012; `null`: outside cards. */
  readonly task: string | null;
  readonly title: string | null;
  readonly program: string;
  /** As the log calls it. */
  readonly model: string;
  readonly model_title: string;
  readonly billing: Billing;
  readonly tokens: Tokens;
  /** At the API prices of its day; `null`: the model had no price. */
  readonly usd: number | null;
  /** In money: what is paid by the token, and a part of the price of the subscription. `null`: that price was not written down. */
  readonly real: number | null;
  /** Dollars for a million tokens of each kind on that day; `null`: there was no price. */
  readonly price: Tokens | null;
}

export const PAID_WORDS: Readonly<Record<Billing, () => string>> = {
  subscription: () => t('Estimate of work by subscription', 'Оценка работы по подписке'),
  api: () => t('Calculated API cost', 'Расчёт по API'),
};
/** Without teams and people where there is one person. */
export function workTable(lines: readonly WorkLine[], many: boolean): Table {
  const text = (id: string, title: string) => ({ id, title, kind: 'text' as const });
  const count = (id: string, title: string) => ({ id, title, kind: 'count' as const });
  return {
    id: 'work',
    title: t('Work', 'Работа'),
    columns: [
      { id: 'day', title: t('Day', 'День'), kind: 'day' },
      ...(many ? [text('team', t('Team', 'Команда'))] : []),
      text('project', t('Project', 'Проект')), text('task', t('Task', 'Задача')), text('title', t('Title', 'Название')),
      ...(many ? [text('person', t('Person', 'Человек'))] : []),
      text('program', t('Program', 'Программа')), text('model', t('Model', 'Модель')), text('paid', t('Payment', 'Оплата')),
      { id: 'usd', title: t('All the work', 'Вся работа'), kind: 'usd' }, { id: 'real', title: t('In money', 'Деньгами'), kind: 'usd' },
      count('tokens', t('Tokens', 'Токены')), count('input', t('Input', 'Вход')), count('cache_write', t('Cache write', 'Запись в кэш')), count('cache_read', t('Cache read', 'Чтение из кэша')), count('output', t('Output', 'Ответ')),
    ],
    rows: lines.map((x) => [
      x.day, ...(many ? [x.team] : []), x.project, x.task, x.title, ...(many ? [x.person] : []), x.program, x.model_title, PAID_WORDS[x.billing](), x.usd, x.real,
      totalTokens(x.tokens), x.tokens.input, x.tokens.cache_write_5m + x.tokens.cache_write_1h, x.tokens.cache_read, x.tokens.output,
    ]),
  };
}
