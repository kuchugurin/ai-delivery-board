// How many cards at which price. An average hides that a few dear ones may take as much as all the others: here it is seen, and said in words.
import { useState } from 'react';
import { median } from '../domain/economics';
import { ENOUGH } from '../domain/insights';
import { t } from '../i18n';
import type { Room } from './CostsCanvas';
import { columnReader, percent } from './CostsTiles';
import styles from './CostsSpread.module.css';

const STEPS = [0, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 1e9];
interface SpreadProps {
  /** In dollars, one for each. */
  readonly prices: readonly number[];
  readonly room: Room;
  readonly empty: string;
  /** "card", and "5 cards". */
  readonly one: string;
  readonly many: (n: number) => string;
  readonly say: (usd: number) => string;
}
export function Spread({ prices, room, empty, one, many, say }: SpreadProps) {
  const [at, setAt] = useState<number | null>(null);
  if (prices.length === 0) return <p className={styles.empty}>{empty}</p>;
  const whole = prices.reduce((n, x) => n + x, 0);
  const few = prices.length < ENOUGH;
  const usual = few ? null : median([...prices]);
  const all = STEPS.slice(0, -1).map((from, i) => {
    const to = STEPS[i + 1] as number;
    return { from, to, cards: prices.filter((x) => x >= from && x < to).length };
  });
  const some = all.map((x) => x.cards > 0);
  const bins = all.slice(some.indexOf(true), some.lastIndexOf(true) + 1);
  const max = Math.max(...bins.map((x) => x.cards));
  const name = (x: (typeof bins)[number]) => (x.from === 0 ? t('under $1', 'до $1') : x.to >= 1e9 ? t(`over $${x.from}`, `от $${x.from}`) : `$${x.from}-${x.to}`);
  const read = at === null ? undefined : bins[at];
  const dear = [...prices].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(prices.length / 10)));
  const taken = percent(dear.reduce((n, x) => n + x, 0), whole) || '0%';
  const words = read
    ? `${name(read)}: ${[many(read.cards), percent(read.cards, prices.length)].filter(Boolean).join(', ')}`
    : few
      ? t(`Accepted with spend: ${prices.length}`, `Принято с расходом: ${prices.length}`)
      : dear.length === 1
      ? t(`The dearest ${one} of ${prices.length} took ${taken} of the money`, `Самая дорогая ${one} из ${prices.length} забрала ${taken} денег`)
      : t(`The dearest ${many(dear.length)} of ${prices.length} took ${taken} of the money`, `Самые дорогие ${many(dear.length)} из ${prices.length} забрали ${taken} денег`);
  return (
    <div className={styles.spread}>
      <p>{words}</p>
      <span className={styles.bins} {...columnReader(bins.length, at, setAt, bins.map((x) => `${name(x)}: ${x.cards}`).join('; '))}>
        {bins.map((x, i) => (
          <i key={x.from} data-on={i === at ? '' : undefined} data-usual={usual !== null && usual >= x.from && usual < x.to ? '' : undefined}>
            <b>{x.cards || ''}</b>
            <i style={{ blockSize: x.cards > 0 ? `max(2px, calc((100% - 22px) * ${x.cards / max}))` : 0 }} />
          </i>
        ))}
      </span>
      <span className={styles.under} aria-hidden>
        {bins.map((x) => (
          <span key={x.from}>{room.wide / bins.length >= 52 ? name(x) : `$${x.from}`}</span>
        ))}
      </span>
      <p data-quiet="">
        {usual === null
          ? t(`The median and the average are said from ${ENOUGH}`, `Медиана и средняя появятся, когда их будет ${ENOUGH}`)
          : t(`Median ${say(usual)}, average ${say(whole / prices.length)}`, `Медиана ${say(usual)}, средняя ${say(whole / prices.length)}`)}
      </p>
    </div>
  );
}
