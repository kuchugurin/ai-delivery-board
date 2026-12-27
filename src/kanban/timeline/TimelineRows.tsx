// The rows of the timeline. Each of them is drawn anew only when something in it has changed: a milestone that is carried draws its own row and that of the next one. What
// follows it in the rows of its cards, the staircase and the days that are left, gets the new place as a variable (--at), and the rows stay as they are.
import { memo, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { CtbButton, CtbIcon } from '../../design-system';
import { goesOn, isAccepted, openQuestions, stageTitle } from '../../domain/board';
import type { Card, Milestone } from '../../domain/board';
import type { Forecast } from '../../domain/outlook';
import { daysTo, stretchesOf } from '../../domain/timeline';
import type { Standing } from '../../domain/timeline';
import { locale, t } from '../../i18n';
import type { Lang } from '../../i18n';
import kanban from '../Kanban.module.css';
import { againWords, factsOf, foldedOf, isAgain, isWaiting } from './plan';
import type { Stop } from './plan';
import { barsOf, sideOf, widthOf, xOf } from './scale';
import type { Axis } from './scale';
import { dayLong, dayShort, daysWords, forecastCell, forecastWords, localDay, pinnedLines } from './words';
import styles from './Timeline.module.css';

/** What all rows are drawn on: the same object as long as the scale stays as it is. */
export interface Sheet {
  readonly axis: Axis;
  readonly today: string;
  /** The line of today. */
  readonly now: number;
  readonly pauses: ReadonlyArray<{ readonly x: number; readonly wide: number; readonly hint: string }>;
  /** There is a column for the forecast. */
  readonly forecast: boolean;
  /** The words in the rows are in this language. */
  readonly lang: Lang;
}
/** The part of the scale in the window. */
export interface Seen {
  readonly from: number;
  readonly wide: number;
}
/** What anybody can do. The same functions on every render, like those of Hands. */
export interface Does {
  readonly fold: (row: string) => void;
  readonly open: (card: string) => void;
  readonly cardMenu: (card: Card, anchor: Element) => void;
}
/** What is done by hand, by the one who leads. */
export interface Hands {
  readonly takeNode: (event: PointerEvent, m: Milestone) => void;
  readonly keys: (event: KeyboardEvent, m: Milestone) => void;
  readonly leave: () => void;
  readonly ask: (m: Milestone) => void;
  readonly reach: (m: Milestone) => void;
  readonly menu: (m: Milestone, anchor: Element) => void;
  readonly takeCard: (event: PointerEvent, card: Card) => void;
}

/** Rows that are not milestones have names of their own among the unfolded ones. */
export const EARLIER = 'earlier';
export const LOOSE = '';
export const acceptedOf = (milestone: string): string => `accepted:${milestone}`;

const at = (x: number): CSSProperties => ({ insetInlineStart: x });
const span = (x: number, wide: number): CSSProperties => ({ insetInlineStart: x, inlineSize: wide });

/** Red is the date that will not hold; what is accepted has the colour of what waits for the human. */
export type Kind = Standing | 'late';
export const kindOf = (standing: Standing, said: Forecast | undefined): Kind => (said?.late ? 'late' : standing);
export const isBegun = (standing: Standing): boolean => standing === 'going' || standing === 'handed_over';

/** What the day of a milestone means: for the one who points at its node, and for the one who hears the page. */
export function nodeWords(m: Milestone, day: string, said: Forecast | undefined, open: number, today: string): string {
  if (m.cancelled) return `${t('Cancelled', 'Отменена')}: ${m.cancelled.reason}`;
  if (m.reached) return [t(`Reached on ${dayLong(day, today)}`, `Пройдена ${dayLong(day, today)}`), ...(open > 0 ? [againWords(open)] : [])].join(', ');
  const left = daysTo(today, day);
  const weekday = new Intl.DateTimeFormat(locale(), { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  const when = left === 0 ? t('today', 'сегодня') : left > 0 ? t(`in ${daysWords(left)}`, `через ${daysWords(left)}`) : t(`${daysWords(-left)} ago`, `${daysWords(-left)} назад`);
  return [`${dayLong(day, today)}, ${weekday}, ${when}`, forecastWords(said, open, today)].filter((x) => x !== '').join('\n');
}
export const stageHint = (card: Card): string | undefined =>
  !isWaiting(card) ? undefined : openQuestions(card).length > 0 ? t('A question has no answer yet', 'Есть вопрос без ответа') : t('It waits to be accepted', 'Ждёт приёмки');

// ---------------------------------------------------------------------------------------------- the date beside its node

/** From the node to the text of its date, and what is around the text. */
const [BESIDE, AROUND, PIN] = [8, 10, 16];
const sizeOf = (m: Milestone, text: string): number => BESIDE + AROUND + widthOf(text) + (goesOn(m) && m.pinned ? PIN : 0);
/** The first day somebody counted on, where the date is another one by now. */
const firstOf = (m: Milestone, day: string, axis: Axis) => (m.pinned && m.pinned.first !== day ? { day: m.pinned.first, x: xOf(axis, m.pinned.first) } : null);
/** The days a late milestone will be ready on; when nobody can say the last of them, up to the end of the scale. It lies under the line of the dates, so none of them covers it. */
const bandOf = (said: Forecast | undefined, axis: Axis) => (said?.late && said.likely ? { from: xOf(axis, said.likely), to: said.safe === null ? Math.round(axis.days * axis.px) : xOf(axis, said.safe) } : null);

/** Beside its node, or at the edge of the window when the node is out of it. */
export type Side = 'left' | 'right' | 'before' | 'after';
const isOut = (side: Side): boolean => side === 'before' || side === 'after';
export function sideFor(m: Milestone, day: string, text: string, from: number | null, { axis, now }: Sheet, seen: Seen): Side {
  const [x, end] = [xOf(axis, day), seen.from + seen.wide];
  if (x < seen.from) return 'before';
  if (x > end) return 'after';
  const first = firstOf(m, day, axis);
  return sideOf(x, sizeOf(m, text), [
    { from: -Infinity, to: seen.from, cost: 6 },
    { from: end, to: Infinity, cost: 6 },
    { from: now, to: now + 1, cost: 1 },
    ...(first ? [{ from: first.x - 5, to: first.x + 5, cost: 0.5 }] : []),
    // The corner of the staircase: under a date the line from the milestone before ends in nothing, and that is worse than all the rest but the edge.
    ...(from === null ? [] : [{ from: from - 1, to: from + 1, cost: 3.5 }]),
  ]);
}

const DAY = 86_400_000;
/** The stages the card went through, and how long it was in each. */
function barWords(card: Card, today: string): string {
  return stretchesOf(card)
    .map((s) => {
      const days = Math.floor(((s.to === null ? Date.now() : Date.parse(s.to)) - Date.parse(s.from)) / DAY);
      return `${stageTitle(s.stage)}: ${days < 1 ? t('less than a day', 'меньше дня') : daysWords(days)}, ${t('from', 'с')} ${dayShort(localDay(s.from), today)}`;
    })
    .join('\n');
}

const Chevron = ({ open }: { readonly open: boolean }) => <CtbIcon name={open ? 'chevron-down' : 'chevron-right'} size="sm" />;

/** The cell of the scale. What is on the film moves sideways with all the others, `edge` stays in the window. */
const Scale = ({ sheet, edge, children }: { readonly sheet: Sheet; readonly edge?: ReactNode; readonly children?: ReactNode }) => (
  <div role="cell" className={styles.scale} data-timeline-scale="">
    <div className={styles.film} data-timeline-film="">
      {sheet.pauses.map((p, i) => (
        <i key={i} className={styles.pause} title={p.hint} style={span(p.x, p.wide)} />
      ))}
      {children}
    </div>
    {edge}
  </div>
);
/** The staircase in a row it only goes through. */
const Pass = ({ line }: { readonly line: 'walked' | 'ahead' | null | undefined }) => (line ? <i className={styles.pass} data-walked={line === 'walked' ? '' : undefined} data-timeline-at="" /> : null);

/** One row for many: it folds and unfolds them. */
export const FoldRow = memo(function FoldRow({ row, title, count, open, drop, tried, inner, line, sheet, does }: {
  readonly row: string;
  readonly title: string;
  readonly count: number;
  readonly open: boolean;
  /** A card would go here. */
  readonly drop?: boolean;
  readonly tried?: boolean;
  /** It stands among the cards of a milestone. */
  readonly inner?: boolean;
  readonly line?: 'walked' | 'ahead' | null;
  readonly sheet: Sheet;
  readonly does: Does;
}) {
  return (
    <div role="row" className={styles.row} data-inner={inner ? '' : undefined} data-drop={drop ? '' : undefined} data-timeline-fold={row}>
      <div role="rowheader" className={styles.title}>
        <button type="button" className={styles.fold} aria-expanded={open} onClick={() => does.fold(row)}>
          <Chevron open={open} />
          <span className={styles.name}>
            {title} <span data-tried={tried ? '' : undefined}>{count}</span>
          </span>
        </button>
      </div>
      <div role="cell" />
      {sheet.forecast ? <div role="cell" /> : null}
      <Scale sheet={sheet}>
        <Pass line={line} />
      </Scale>
      <div role="cell" />
    </div>
  );
});

export const CardRow = memo(function CardRow({ card, line, ahead, away, sheet, does, hands }: {
  readonly card: Card;
  /** The line from milestone to milestone passes through the row. */
  readonly line: 'walked' | 'ahead' | null;
  /** The milestone goes on: what is not accepted has the days until it before it. */
  readonly ahead: boolean;
  /** It is in the hand now. */
  readonly away: boolean;
  readonly sheet: Sheet;
  readonly does: Does;
  readonly hands: Hands | null;
}) {
  const { axis, today, now } = sheet;
  const accepted = isAccepted(card.stage);
  const words = barWords(card, today);
  return (
    // A press anywhere on the row opens the card, as in the list. For the keyboard the title is a button.
    <div role="row" className={styles.row} data-card="" data-away={away ? '' : undefined} data-timeline-card={card.id} onClick={(e) => ((e.target as Element).closest('button') ? undefined : does.open(card.id))}>
      <div role="rowheader" className={styles.title}>
        <button type="button" className={styles.card} onPointerDown={hands ? (e) => hands.takeCard(e, card) : undefined} onClick={() => does.open(card.id)}>
          <span className={styles.no}>{card.id}</span>
          <span className={styles.name} title={card.title}>
            {card.title}
          </span>
        </button>
      </div>
      <div role="cell" data-yours={isWaiting(card) ? '' : undefined} title={stageHint(card)}>
        {stageTitle(card.stage)}
      </div>
      {sheet.forecast ? <div role="cell" /> : null}
      <Scale sheet={sheet}>
        {ahead && !accepted ? <i className={styles.ahead} style={at(now)} data-timeline-at="" /> : null}
        <Pass line={line} />
        {barsOf(axis, stretchesOf(card), now).map((b, i) => (
          <i key={i} className={styles.bar} data-waits={b.waits ? '' : undefined} title={words} style={span(b.x, b.wide)} />
        ))}
      </Scale>
      <div role="cell" className={styles.more}>
        {/* One that lies in the archive is opened there. */}
        {'shelf' in card ? null : (
          <button type="button" className={kanban.rowMenu} aria-label={t(`Actions with ${card.id}`, `Действия с ${card.id}`)} aria-haspopup="menu" data-kanban-card-menu={card.id} onClick={(e) => does.cardMenu(card, e.currentTarget)}>
            <CtbIcon name="more" size="sm" />
          </button>
        )}
      </div>
    </div>
  );
});

export interface GroupProps {
  readonly stop: Stop;
  readonly sheet: Sheet;
  readonly said: Forecast | undefined;
  /** Where it stands: a day that is tried counts. */
  readonly day: string;
  /** That day in the table, and where it is written. */
  readonly text: string;
  readonly side: Side;
  /** It is moved now, or goes along with the one that is. */
  readonly moved: 'held' | 'along' | undefined;
  /** Where the line comes from; `null`: it begins here, or passes by. */
  readonly from: number | null;
  /** The line goes on from here: to one that is reached or to one that is ahead. */
  readonly on: 'walked' | 'ahead' | null;
  readonly open: boolean;
  /** The accepted cards are unfolded too, where they are one row. */
  readonly openAccepted: boolean;
  /** The card in the hand, when it is of this milestone; when it would leave it, and when it would come to it. */
  readonly away: Card | null;
  readonly leaving: Card | null;
  readonly coming: Card | null;
  readonly held: (card: string) => boolean;
  readonly copied: boolean;
  readonly does: Does;
  readonly hands: Hands | null;
}

export const Group = memo(function Group({ stop, sheet, said, day, text, side, moved, from, on, open, openAccepted, away, leaving, coming, held, copied, does, hands }: GroupProps) {
  const { m, parts, standing, cards } = stop;
  const { axis, today } = sheet;
  const [goes, kind, x] = [goesOn(m), kindOf(standing, said), xOf(axis, day)];
  // That work was sent back after the milestone was reached has to be seen without a press.
  const facts = open || isAgain(stop) ? factsOf(stop, hands !== null, held) : null;
  const root = useRef<HTMLDivElement>(null);
  // On the lines themselves and not on the group: the browser would count the style of everything in it anew, on every step of the hand.
  useLayoutEffect(() => root.current?.querySelectorAll<HTMLElement>('[data-timeline-at]').forEach((el) => el.style.setProperty('--at', `${x}px`)));

  // Somebody else may have thrown away the card in the hand: then it is not among them any more.
  const [come, gone] = [coming === null ? [] : [coming], [...parts.open, ...parts.accepted].filter((c) => c.id === leaving?.id)];
  const done = parts.accepted.length + come.filter((c) => isAccepted(c.stage)).length - gone.filter((c) => isAccepted(c.stage)).length;
  const all = parts.open.length + parts.accepted.length + come.length - gone.length;
  const date = <Day stop={stop} kind={kind} day={day} text={text} side={side} x={x} today={today} said={said} moved={moved} hands={goes ? hands : null} />;

  return (
    <div ref={root} role="rowgroup" data-timeline-group={m.id} data-kind={kind}>
      <div className={styles.stop} data-drop={coming ? '' : undefined}>
        <div role="row" className={styles.row} data-goes={goes ? '' : undefined}>
          <div role="rowheader" className={styles.title}>
            {cards.length > 0 ? (
              <button type="button" className={styles.fold} aria-expanded={open} title={m.title} onClick={() => does.fold(m.id)}>
                <Chevron open={open} />
                <span className={styles.name}>{m.title}</span>
              </button>
            ) : (
              <span className={styles.fold} data-bare="" title={m.title}>
                <span className={styles.name}>{m.title}</span>
              </span>
            )}
          </div>
          <div role="cell" data-tried={coming || leaving ? '' : undefined} title={all === 0 ? undefined : t(`Accepted: ${done} of ${all}`, `Принято: ${done} из ${all}`)}>
            {all === 0 ? '' : `${done}/${all}`}
          </div>
          {!sheet.forecast ? null : standing === 'accepted' && hands !== null ? (
            <div role="cell">
              <CtbButton variant="secondary" size="sm" onPress={() => hands.reach(m)}>
                {t('Reached', 'Точка пройдена')}
              </CtbButton>
            </div>
          ) : (
            <Said said={said} open={parts.open.length} sheet={sheet} />
          )}
          <Scale sheet={sheet} edge={isOut(side) ? date : null}>
            <Way from={from} to={x} on={on} walked={standing === 'reached'} />
            <Place stop={stop} kind={kind} day={day} text={text} side={side} x={x} axis={axis} today={today} said={said} moved={moved} hands={goes ? hands : null} />
            {isOut(side) ? null : date}
          </Scale>
          <div role="cell" className={styles.more}>
            {hands === null ? null : (
              <button type="button" className={kanban.rowMenu} aria-label={t(`Actions with "${m.title}"`, `Действия с "${m.title}"`)} aria-haspopup="menu" data-timeline-menu={m.id} onClick={(e) => hands.menu(m, e.currentTarget)}>
                <CtbIcon name={copied ? 'check' : 'more'} size="sm" />
              </button>
            )}
          </div>
        </div>
        {facts && (facts.waits || facts.still) ? (
          <div role="row" className={styles.row} data-facts="">
            <div role="cell" aria-colspan={sheet.forecast ? 3 : 2} className={styles.facts}>
              {facts.waits ? (
                <span>
                  <i />
                  {facts.waits}
                </span>
              ) : null}
              {facts.still ? <span>{facts.still}</span> : null}
            </div>
            <Scale sheet={sheet}>
              <Pass line={on} />
            </Scale>
            <div role="cell" />
          </div>
        ) : null}
      </div>
      {open ? <Cards stop={stop} line={on} openAccepted={openAccepted} away={away?.id} sheet={sheet} does={does} hands={hands} /> : null}
    </div>
  );
});

/** Apart from the row of their milestone, which is drawn with every day it passes. */
const Cards = memo(function Cards({ stop: { m, cards }, line, openAccepted, away, sheet, does, hands }: {
  readonly stop: Stop;
  readonly line: 'walked' | 'ahead' | null;
  readonly openAccepted: boolean;
  readonly away: string | undefined;
  readonly sheet: Sheet;
  readonly does: Does;
  readonly hands: Hands | null;
}) {
  const { accepted, rest } = foldedOf(cards);
  const row = (card: Card) => <CardRow key={card.id} card={card} line={line} ahead={goesOn(m)} away={away === card.id} sheet={sheet} does={does} hands={hands} />;
  return (
    <>
      {accepted.length > 0 ? <FoldRow row={acceptedOf(m.id)} title={t('Accepted:', 'Принято:')} count={accepted.length} open={openAccepted} inner line={line} sheet={sheet} does={does} /> : null}
      {openAccepted ? accepted.map(row) : null}
      {rest.map(row)}
    </>
  );
});

/** The forecast stays as it is for most of the days a node passes, and is not put into words again. */
const Said = memo(function Said({ said, open, sheet: { today } }: { readonly said: Forecast | undefined; readonly open: number; readonly sheet: Sheet }) {
  return (
    <div role="cell" data-late={said?.late ? '' : undefined} title={forecastWords(said, open, today) || undefined}>
      {forecastCell(said, open, today)}
    </div>
  );
});

/** The staircase in the row of a milestone: it comes from the one before, and goes down to the next one. */
function Way({ from, to, on, walked }: { readonly from: number | null; readonly to: number; readonly on: 'walked' | 'ahead' | null; readonly walked: boolean }) {
  return (
    <>
      {/* A date in the hand may stand before the one it comes after. */}
      {from === null ? null : <i className={styles.in} data-back={to < from ? '' : undefined} data-walked={walked ? '' : undefined} style={span(Math.min(from, to), Math.abs(to - from))} />}
      {on === null ? null : <i className={styles.out} data-walked={on === 'walked' ? '' : undefined} style={at(to)} />}
    </>
  );
}

/** A first date nearer than this is under the node itself, or leaves a crumb of the line between them. */
const NEAR = 20;
const sizeOfWork = ({ parts }: Stop): number => parts.open.length + parts.accepted.length;

/** The node, and what is said about its date: the first one, and the one that will come out. */
function Place({ stop, kind, day, text, side, x, axis, today, said, moved, hands }: {
  readonly stop: Stop;
  readonly kind: Kind;
  readonly day: string;
  readonly text: string;
  readonly side: Side;
  readonly x: number;
  readonly axis: Axis;
  readonly today: string;
  readonly said: Forecast | undefined;
  readonly moved: 'held' | 'along' | undefined;
  readonly hands: Hands | null;
}) {
  const { m, parts, standing, board } = stop;
  const [band, first] = [bandOf(said, axis), firstOf(m, day, axis)];
  const [a, b] = side === 'left' ? [x - sizeOf(m, text), x] : [x, x + sizeOf(m, text)];
  // Nobody reads it while the day is another one with every step.
  const words = moved ? undefined : nodeWords(m, day, said, parts.open.length, today);
  const look = { 'data-kind': kind, 'data-begun': isBegun(standing) ? '' : undefined, 'data-moved': moved };
  return (
    <>
      {band ? <i className={styles.band} title={forecastWords(said, parts.open.length, today)} style={span(band.from, Math.max(6, band.to - band.from))} /> : null}
      {first && Math.abs(first.x - x) >= NEAR && (isOut(side) || first.x + 5 < a || first.x - 5 > b) ? (
        <i
          className={styles.first}
          title={[t(`First date: ${dayLong(first.day, today)}`, `Первая дата: ${dayLong(first.day, today)}`), ...pinnedLines(board, m, sizeOfWork(stop), today)].join('\n')}
          style={at(first.x)}
        />
      ) : null}
      {hands ? (
        <button
          type="button"
          className={styles.node}
          {...look}
          title={words}
          aria-label={`${m.title}: ${words ?? text}`}
          data-timeline-node={m.id}
          style={at(x)}
          onPointerDown={(e) => hands.takeNode(e, m)}
          onClick={() => hands.ask(m)}
          onKeyDown={(e) => hands.keys(e, m)}
          onBlur={hands.leave}
        />
      ) : (
        <span role="img" className={styles.node} {...look} title={words} aria-label={`${m.title}: ${words ?? text}`} data-timeline-node={m.id} style={at(x)} />
      )}
    </>
  );
}

/** The words are taken in the hand like their node, which is small. For the keyboard and for a finger there is the node itself, and a press. */
function Day({ stop, kind, day, text, side, x, today, said, moved, hands }: {
  readonly stop: Stop;
  readonly kind: Kind;
  readonly day: string;
  readonly text: string;
  readonly side: Side;
  readonly x: number;
  readonly today: string;
  readonly said: Forecast | undefined;
  readonly moved: 'held' | 'along' | undefined;
  readonly hands: Hands | null;
}) {
  const { m, parts, board } = stop;
  const pinned = goesOn(m) ? m.pinned : undefined;
  const pin = pinned ? t(`Pinned on ${dayLong(localDay(pinned.at), today)}`, `Дата закреплена ${dayLong(localDay(pinned.at), today)}`) : '';
  return (
    <span
      className={styles.day}
      data-kind={kind}
      data-moved={moved}
      data-side={side}
      data-timeline-day={day}
      data-timeline-take={hands ? '' : undefined}
      style={isOut(side) ? undefined : side === 'left' ? { insetInlineEnd: `calc(100% - ${x}px)` } : at(x)}
      onPointerDown={hands && !isOut(side) ? (e) => (e.pointerType === 'touch' ? undefined : hands.takeNode(e, m)) : undefined}
      onClick={hands ? () => hands.ask(m) : undefined}
    >
      {/* Its node is out of the window: there. */}
      {isOut(side) ? <i>{side === 'before' ? '\u2190' : '\u2192'}</i> : null}
      <span title={moved ? undefined : nodeWords(m, day, said, parts.open.length, today)}>{text}</span>
      {pinned ? (
        <span role="img" aria-label={pin} className={styles.pin} title={[pin, ...pinnedLines(board, m, sizeOfWork(stop), today)].join('\n')}>
          <CtbIcon name="pin" size="sm" />
        </span>
      ) : null}
    </span>
  );
}
