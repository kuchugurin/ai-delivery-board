import { formatUsdShort } from '../domain/economics';
import type { Spending } from '../domain/spending';
import { t } from '../i18n';

/** How much of the work the page knows about: with little of it bound, the numbers of tasks say little too. */
export function boundWords({ bound, money }: Spending): string | null {
  if (bound === null) return null;
  const say = (n: number) => (n > 0.99 && n < 1 ? '99%' : `${Math.round(n * 100)}%`);
  const outside = money.outside > 0 ? t(`. Outside the projects went ${formatUsdShort(money.outside)} of the subscriptions`, `. Вне проектов ушло ${formatUsdShort(money.outside)} подписки`) : '';
  return t(`Bound to a project ${say(bound.project)}, to a task ${say(bound.task)}`, `Привязано к проекту ${say(bound.project)}, к задаче ${say(bound.task)}`) + outside;
}
