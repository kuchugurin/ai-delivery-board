// What the prices were, in the database of the board. The list itself is a file (config/economics.json): a person edits it, and it says what a million
// tokens costs now. What it said before is kept here, so that a new price does not count the past anew: it begins on the day the board sees it.
// The price of a subscription is not in any list. The person writes it down on the page, and it is kept here with its days.
//
// A slip is put right within a day: a line that is younger is replaced, not followed by another one (domain/dated.ts has the rules).

import { Refusal, localIso } from '../src/domain/board.ts';
import { beginOf } from '../src/domain/dated.ts';
import type { Dated } from '../src/domain/dated.ts';
import { HARNESSES, TOKEN_KINDS, withSubscriptions } from '../src/domain/economics.ts';
import type { EconomicsConfig, HarnessId, Tokens, UsageLedger } from '../src/domain/economics.ts';
import { t } from '../src/i18n/index.ts';
import type { BoardDb } from './db.ts';

const FRESH_MS = 24 * 60 * 60 * 1000;
const KINDS = TOKEN_KINDS.join(', ');
type Line<T> = Dated<T> & { readonly set_at: string };

export class Prices {
  constructor(
    private readonly db: BoardDb,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private today(): string {
    return localIso(this.now()).slice(0, 10);
  }
  private isFresh(line: Line<unknown>): boolean {
    return Date.parse(line.set_at) > this.now().getTime() - FRESH_MS;
  }
  private lines<T>(table: 'model_prices' | 'subscriptions', valueOf: (row: Record<string, string | number | null>) => T): Map<string, Line<T>[]> {
    const found = new Map<string, Line<T>[]>();
    for (const row of this.db.all(`SELECT * FROM ${table} WHERE tenant_id = 1 ORDER BY since DESC`)) {
      const name = String(row.name);
      found.set(name, [...(found.get(name) ?? []), { since: String(row.since), set_at: String(row.set_at), value: valueOf(row) }]);
    }
    return found;
  }
  /** One line, in place of the one that begins on the same day. */
  private put(table: 'model_prices' | 'subscriptions', columns: string, name: string, since: string, values: readonly number[]): void {
    this.db.open().prepare(`INSERT OR REPLACE INTO ${table} (tenant_id, name, since, set_at, ${columns}) VALUES (1, ?, ?, ?, ${values.map(() => '?').join(', ')})`).run(name, since, localIso(this.now()), ...values);
  }
  private together(write: () => void): void {
    this.db.start();
    const { commit, rollback } = this.db.begin();
    try {
      write();
      commit();
    } catch (e) {
      rollback();
      throw e;
    }
  }

  private kept(): Map<string, Line<Tokens>[]> {
    return this.lines('model_prices', (row) => Object.fromEntries(TOKEN_KINDS.map((k) => [k, Number(row[k])])) as Tokens);
  }

  /** The settings with what the prices were, and with what the prices of subscriptions say about the way of paying. */
  history(config: EconomicsConfig): EconomicsConfig {
    return { ...config, billing_rules: withSubscriptions(config.billing_rules, this.subscriptions()), history: Object.fromEntries([...this.kept()].map(([model, list]) => [model, list.map(({ since, value }) => ({ since, value }))])) };
  }

  /** The same, and what the file says now is noted if it is new. Before there is something to count (`ledger`), there is nothing to keep. */
  dated(config: EconomicsConfig, ledger: Pick<UsageLedger, 'sessions'>): EconomicsConfig {
    const newIn = (kept: Map<string, Line<Tokens>[]>) =>
      Object.entries(config.models).filter(([model, price]) => ((last) => !last || TOKEN_KINDS.some((k) => last.value[k] !== price[k]))(kept.get(model)?.[0]));
    if (ledger.sessions.length > 0 && newIn(this.kept()).length > 0) {
      this.together(() => {
        const kept = this.kept(); // another window may have been first
        for (const [model, price] of newIn(kept)) {
          const last = kept.get(model)?.[0];
          const slip = last && this.isFresh(last) ? last.since : null;
          this.put('model_prices', KINDS, model, last === undefined ? '' : (slip ?? this.today()), TOKEN_KINDS.map((k) => price[k]));
        }
      });
    }
    return this.history(config);
  }

  subscriptions(): { harness: HarnessId; history: Dated<number>[] }[] {
    return [...this.lines('subscriptions', (row) => Number(row.month_usd))].map(([harness, list]) => ({ harness: harness as HarnessId, history: list.map(({ since, value }) => ({ since, value })) }));
  }

  /** What all the subscriptions of a program cost in a month, from a day on. 0: there is none any more. */
  setSubscription(harness: unknown, month: unknown, asked: unknown): void {
    if (!HARNESSES.some((h) => h.id === harness) || typeof month !== 'number' || !(month >= 0 && month <= 1e6)) {
      throw new Refusal('invalid_subscription', t('A subscription is a number of dollars for a month.', 'Подписка - число долларов в месяц.'), 400);
    }
    const isDay = typeof asked === 'string' && /^20\d\d-\d\d-\d\d$/.test(asked) && !Number.isNaN(Date.parse(asked)) && Date.parse(asked) < this.now().getTime() + 366 * FRESH_MS;
    if (!(asked === undefined || asked === null || asked === '' || isDay)) throw new Refusal('invalid_day', t('Since which day? Not later than in a year.', 'С какого дня? Не позже чем через год.'), 400);
    this.together(() => {
      const lines = this.lines('subscriptions', (row) => Number(row.month_usd)).get(harness as string) ?? [];
      const today = this.today();
      const current = lines.find((x) => x.since <= today);
      const first = lines.filter((x) => !this.isFresh(x)).at(-1)?.since ?? null;
      const wanted = isDay ? (asked as string) : current && this.isFresh(current) ? current.since : null;
      const since = lines.some((x) => x.since === wanted && this.isFresh(x)) ? wanted : beginOf(wanted, today, first);
      if (since === null) throw new Refusal('price_of_the_past', t('Those days have a price already, and it stays. A new one begins today or later.', 'У этих дней цена уже есть, она не меняется. Новая может начаться сегодня или позже.'), 409);
      this.put('subscriptions', 'month_usd', harness as string, since, [month]);
    });
  }
}
