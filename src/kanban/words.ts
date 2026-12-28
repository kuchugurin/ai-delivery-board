import { formatUsdShort } from '../domain/economics';
import type { Spending } from '../domain/spending';
import { t } from '../i18n';

/** How much of the work the page knows about: with little of it matched, the numbers of tasks say little too. */
export function boundWords({ bound, money }: Spending): string | null {
  if (bound === null) return null;
  const say = (n: number) => (n > 0.99 && n < 1 ? '99%' : `${Math.round(n * 100)}%`);
  const outside = money.outside > 0 ? t(`. Outside the projects went ${formatUsdShort(money.outside)} of the subscriptions`, `. Вне проектов ушло ${formatUsdShort(money.outside)} подписки`) : '';
  return t(`${say(bound.project)} of the tokens are matched to a project, ${say(bound.task)} to a task`, `Проект известен для ${say(bound.project)} токенов, задача - для ${say(bound.task)}`) + outside;
}
