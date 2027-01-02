// The rows of the timeline. Each of them is drawn anew only when something in it has changed: a milestone that is carried draws its own row and that of the next one. What
// follows it in the rows of its cards, the line of its date, gets the new place as a variable (--at), and the rows stay as they are.
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { CtbButton, CtbIcon, CtbTextField } from '../../design-system';
import { acceptedAt, goesOn, isAccepted, openQuestions, stageTitle } from '../../domain/board';
import type { Card, Milestone } from '../../domain/board';
import type { Forecast, Laid } from '../../domain/outlook';
import { daysTo, isBegun, stretchesOf } from '../../domain/timeline';
import type { Parts, Standing } from '../../domain/timeline';
import { locale, t } from '../../i18n';
import type { Lang } from '../../i18n';
import kanban from '../Kanban.module.css';
import { QuickAdd } from '../QuickAdd';
import { againWords, factsOf, foldedOf, isAgain, isPlanLate, isWaiting, wholeOf } from './plan';
import type { Stop } from './plan';
import { barsOf, sideOf, spanOf, widthOf, xOf } from './scale';
import type { Axis } from './scale';
import type { Step, Verdict } from './verdict';
import { bandWords, dayLong, dayShort, daysWords, evenWords, forecastWords, laidHint, laidWords, localDay, pinnedLines } from './words';
import styles from './Timeline.module.css';

/** What all rows are drawn on: the same object as long as the scale stays as it is. */
export interface Sheet {
  readonly axis: Axis;
  readonly today: string;
  /** The line of today. */
  readonly now: number;
  readonly pauses: ReadonlyArray<{ readonly x: number; readonly wide: number; readonly hint: string }>;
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
export type Edge = 'whole' | 'from' | 'to' | 'new';
export interface Days {
  readonly from: string;
  readonly to: string;
}
/** What is done by hand, by the one who leads. */
export interface Hands {
  readonly takeNode: (event: PointerEvent, m: Milestone) => void;
  readonly keys: (event: KeyboardEvent, m: Milestone) => void;
  readonly leave: () => void;
  readonly ask: (m: Milestone, anchor: Element) => void;
  readonly reach: (m: Milestone) => void;
  readonly menu: (m: Milestone, anchor: Element) => void;
  readonly takeCard: (event: PointerEvent, card: Card) => void;
  /** The days a card is planned for: all of them, one of their ends, or new ones over an empty row. */
  readonly takeDays: (event: PointerEvent, card: Card, edge: Edge) => void;
  readonly daysByKeys: (event: KeyboardEvent, card: Card) => void;
  /** The name is written anew in its place; `null`: it is over. */
  readonly rename: (id: string | null) => void;
  readonly renamed: (id: string, title: string) => void;
  readonly help: (m: Milestone, step: Step) => void;
  readonly choose: (m: Milestone) => void;
  /** Whose field for a new card is open. */
  readonly newCard: (milestone: string | null) => void;
}

/** Rows that are not milestones have names of their own among the unfolded ones. */
export const PASSED = 'passed';
export const OFF = 'off';
export const LOOSE = '';
export const acceptedOf = (milestone: string): string => `accepted:${milestone}`;

const at = (x: number): CSSProperties => ({ insetInlineStart: x });
const span = (x: number, wide: number): CSSProperties => ({ insetInlineStart: x, inlineSize: wide });

/** Red is the date that will not hold; what is accepted has the colour of what waits for the human. */
export type Kind = Standing | 'late';
export const kindOf = (standing: Standing, said: Forecast | undefined): Kind => (said?.late ? 'late' : standing);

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
const [BESIDE, AROUND, PIN] = [12, 10, 16];
const sizeOf = (m: Milestone, text: string): number => BESIDE + AROUND + widthOf(text) + (goesOn(m) && m.pinned ? PIN : 0);
/** The first day somebody counted on, where the date is another one by now. */
const firstOf = (m: Milestone, day: string, axis: Axis) => (m.pinned && m.pinned.first !== day ? { day: m.pinned.first, x: xOf(axis, m.pinned.first) } : null);

/** Beside its node, or at the edge of the window when the node is out of it. */
export type Side = 'left' | 'right' | 'before' | 'after';
const isOut = (side: Side): boolean => side === 'before' || side === 'after';
export function sideFor(m: Milestone, day: string, text: string, { axis }: Sheet, seen: Seen): Side {
  const [x, end] = [xOf(axis, day), seen.from + seen.wide];
  if (x < seen.from) return 'before';
  if (x > end) return 'after';
  const first = firstOf(m, day, axis);
  return sideOf(x, sizeOf(m, text), [
    { from: -Infinity, to: seen.from, cost: 6 },
    { from: end, to: Infinity, cost: 6 },
    // The way comes to the node from the left.
    { from: -Infinity, to: x - 1, cost: 2 },
    ...(first ? [{ from: first.x - 5, to: first.x + 5, cost: 0.5 }] : []),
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
const Scale = ({ sheet, edge, children, ...more }: { readonly sheet: Sheet; readonly edge?: ReactNode; readonly children?: ReactNode; readonly onPointerDown?: (e: PointerEvent) => void; readonly 'data-draws'?: '' }) => (
  <div role="cell" className={styles.scale} data-timeline-scale="" {...more}>
    <div className={styles.film} data-timeline-film="">
      {sheet.pauses.map((p, i) => (
        <i key={i} className={styles.pause} title={p.hint} style={span(p.x, p.wide)} />
      ))}
      {children}
    </div>
    {edge}
  </div>
);
/** The line of the date of a milestone, through the rows of all its cards: what is needed for it has to end on the left of it. */
const Due = ({ passed }: { readonly passed: boolean }) => <i className={styles.due} data-passed={passed ? '' : undefined} data-timeline-at="" />;

/** A name that is written anew in its place. Enter and leaving the field keep it, Esc does not. */
function NameField({ label, title, onDone }: { readonly label: string; readonly title: string; readonly onDone: (title: string | null) => void }) {
  const [typed, setTyped] = useState(title);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.querySelector('input')?.select(), []);
  const isOver = useRef(false);
  const finish = (next: string | null) => {
    if (isOver.current) return;
    isOver.current = true;
    onDone(next === null || next.trim() === '' || next.trim() === title ? null : next.trim());
  };
  return (
    <div
      ref={root}
      className={styles.rename}
      data-timeline-rename=""
      onBlur={() => finish(typed)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter' ? typed : null);
      }}
    >
      <CtbTextField label={label} labelHidden value={typed} onChange={setTyped} />
    </div>
  );
}

/** One row for many: it folds and unfolds them. */
export const FoldRow = memo(function FoldRow({ row, title, count, open, drop, tried, inner, line, sheet, does, children }: {
  readonly row: string;
  readonly title: string;
  readonly count: number;
  readonly open: boolean;
  /** A card would go here. */
  readonly drop?: boolean;
  readonly tried?: boolean;
  /** It stands among the cards of a milestone. */
  readonly inner?: boolean;
  /** The date of that milestone has passed, or not. */
  readonly line?: { readonly passed: boolean };
  readonly sheet: Sheet;
  readonly does: Does;
  /** What it folds, small on the scale. */
  readonly children?: ReactNode;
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
      <div role="cell" />
      <Scale sheet={sheet}>
        {line ? <Due passed={line.passed} /> : null}
        {children}
      </Scale>
      <div role="cell" />
    </div>
  );
});

/** Those reached, in one row: a small node for each, and the way from one to the next. */
export const PassedNodes = memo(function PassedNodes({ stops, sheet, goesDown }: { readonly stops: readonly Stop[]; readonly sheet: Sheet; readonly goesDown: boolean }) {
  const { axis, today } = sheet;
  const places = stops.map(({ m }) => ({ m, day: m.reached?.on ?? m.due, x: xOf(axis, m.reached?.on ?? m.due) }));
  const [first, last] = [places[0], places.at(-1)];
  return (
    <>
      {first && last && last.x > first.x ? <i className={styles.track} style={span(first.x, last.x - first.x)} /> : null}
      {last && goesDown ? <i className={styles.out} style={at(last.x)} /> : null}
      {places.map(({ m, day, x }) => (
        <span key={m.id} role="img" className={styles.node} data-small="" data-kind="reached" title={`${m.title}: ${dayLong(day, today)}`} aria-label={`${m.title}: ${dayLong(day, today)}`} style={at(x)} />
      ))}
    </>
  );
});

export const CardRow = memo(function CardRow({ card, turn, line, due, planned, laid, away, mark, naming, sheet, does, hands }: {
  readonly card: Card;
  /** Its place in the queue of its milestone; `null`: it is accepted; `undefined`: it stands in no milestone. */
  readonly turn: number | null | undefined;
  /** The line of the date of its milestone passes through the row. */
  readonly line: { readonly passed: boolean } | undefined;
  /** The date itself, for the days that end after it. */
  readonly due: string | undefined;
  /** The days it is planned for; those that are tried now count. */
  readonly planned: Days | undefined;
  /** Where the layout puts it; what a person has planned goes before that. */
  readonly laid: Laid | undefined;
  /** It is in the hand now. */
  readonly away: boolean;
  /** A card in the hand would stand before this one, or after it. */
  readonly mark: 'top' | 'low' | undefined;
  readonly naming: boolean;
  readonly sheet: Sheet;
  readonly does: Does;
  readonly hands: Hands | null;
}) {
  const { axis, today, now } = sheet;
  const accepted = isAccepted(card.stage);
  const words = barWords(card, today);
  const [stretches, done] = [stretchesOf(card), accepted ? acceptedAt(card) : null];
  const doneOn = done === null ? null : localDay(done);
  const canDraw = hands !== null && !accepted && !isWaiting(card) && planned === undefined && !('shelf' in card);
  const own = accepted ? undefined : planned;
  const auto = accepted || own !== undefined ? undefined : laid;
  const days = own ?? (auto === undefined || auto.kind === 'far' ? undefined : auto);
  return (
    // A press anywhere on the row opens the card, as in the list. For the keyboard the title is a button.
    <div
      role="row"
      className={styles.row}
      data-card=""
      data-of={turn === undefined ? undefined : ''}
      data-away={away ? '' : undefined}
      data-mark={mark}
      data-timeline-card={card.id}
      onClick={(e) => ((e.target as Element).closest('button, input, [data-timeline-scale]') ? undefined : does.open(card.id))}
    >
      <div role="rowheader" className={styles.title}>
        {naming && hands ? (
          <NameField
            label={t(`Name of ${card.id}`, `Название ${card.id}`)}
            title={card.title}
            onDone={(title) => {
              hands.rename(null);
              if (title !== null) hands.renamed(card.id, title);
            }}
          />
        ) : (
          <button
            type="button"
            className={styles.card}
            onPointerDown={hands ? (e) => hands.takeCard(e, card) : undefined}
            onClick={() => does.open(card.id)}
            onKeyDown={hands && !accepted ? (e) => (e.key === 'F2' ? hands.rename(card.id) : undefined) : undefined}
          >
            {turn === undefined ? null : (
              <span className={styles.turn} title={turn === null ? t('Accepted', 'Принята') : hands ? t('Its turn. Pull the row higher or lower', 'Место в очереди. Перетащите строку выше или ниже') : t('Its turn', 'Место в очереди')}>
                {turn ?? <CtbIcon name="check" size="sm" />}
              </span>
            )}
            <span className={styles.no}>{card.id}</span>
            <span className={styles.name} title={card.title}>
              {card.title}
            </span>
          </button>
        )}
      </div>
      <div role="cell" data-yours={isWaiting(card) ? '' : undefined} title={stageHint(card)}>
        {stageTitle(card.stage)}
      </div>
      <div role="cell">
        {own !== undefined ? (
          <span className={styles.when} data-own="" data-late={isPlanLate(own, due, today) ? '' : undefined} title={t('Planned by hand', 'Намечено руками')}>
            {dayShort(own.to, today)}
          </span>
        ) : auto !== undefined ? (
          <span className={styles.when} data-late={auto.late ? '' : undefined} title={laidHint(auto, due, today)}>
            {laidWords(auto, today)}
          </span>
        ) : null}
      </div>
      <Scale sheet={sheet} edge={auto?.kind === 'far' ? <span className={styles.beyond} title={laidHint(auto, due, today)}>{t('more than two months ahead', 'дальше двух месяцев')}</span> : null} {...(canDraw ? { 'data-draws': '' as const, onPointerDown: (e: PointerEvent) => hands.takeDays(e, card, 'new') } : {})}>
        {line ? <Due passed={line.passed} /> : null}
        {barsOf(axis, stretches, now).map((b, i) => (
          <i key={i} className={styles.bar} data-waits={b.waits ? '' : undefined} title={words} style={span(b.x, b.wide)} />
        ))}
        {doneOn ? <i className={styles.got} title={t(`Accepted on ${dayLong(doneOn, today)}`, `Принята ${dayLong(doneOn, today)}`)} style={at(xOf(axis, doneOn))} /> : null}
        {days ? <Frame card={card} days={days} laid={own === undefined ? auto : undefined} due={due} sheet={sheet} hands={hands} /> : null}
        {canDraw && auto === undefined ? (
          <span className={styles.hint} style={at(now + 14)}>
            {t('draw over its days with the mouse', 'проведите мышью, когда её делать')}
          </span>
        ) : null}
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

/** Narrower than this there is no room for the number of days. */
const ROOM = 54;
/**
 * The days of a card: those a person has drawn, or with `laid` those of the layout, which become a person's own when they are pulled. One button for both, so the keyboard stays on it. When
 * the work has begun, only the end can be moved.
 */
function Frame({ card, days, laid, due, sheet: { axis, today, now }, hands }: { readonly card: Card; readonly days: Days; readonly laid: Laid | undefined; readonly due: string | undefined; readonly sheet: Sheet; readonly hands: Hands | null }) {
  const [begun, long] = [isBegun(card), daysTo(days.from, days.to) + 1];
  const whole = spanOf(axis, days.from, days.to);
  const x = begun ? Math.max(whole.x, now + 2) : whole.x;
  const wide = Math.max(6, whole.x + whole.wide - x);
  const isLate = laid?.late ?? isPlanLate(days, due, today);
  const words = (
    laid === undefined
      ? [
          `${dayLong(days.from, today)} - ${dayLong(days.to, today)}, ${daysWords(long)}`,
          ...(isLate && due !== undefined ? [days.to > due ? t(`Ends after its milestone: ${dayLong(due, today)}`, `Кончается позже точки: ${dayLong(due, today)}`) : t(`The date of its milestone has passed: ${dayLong(due, today)}`, `Дата точки уже прошла: ${dayLong(due, today)}`)] : []),
          ...(hands ? [begun ? t('Its end can be pulled', 'Конец можно тянуть') : t('Move it, or pull it by its edges', 'Двигается и тянется за края')] : []),
        ]
      : [laidHint(laid, due, today), ...(hands ? [t('Pull it to set days of your own', 'Потяните, чтобы поставить на свои дни')] : [])]
  ).join('. ');
  const face = laid === undefined && wide > ROOM ? daysWords(long) : '';
  if (hands === null) return <span role="img" aria-label={words} className={styles.frame} data-laid={laid?.kind} data-late={isLate ? '' : undefined} title={words} style={span(x, wide)}>{face}</span>;
  return (
    <button
      type="button"
      className={styles.frame}
      data-laid={laid?.kind}
      data-late={isLate ? '' : undefined}
      data-timeline-days={card.id}
      title={words}
      aria-label={
        laid === undefined
          ? t(`Planned days of ${card.id}: ${words}. Arrows move them, Shift with arrows moves the end`, `Намеченные дни ${card.id}: ${words}. Стрелки двигают, Shift и стрелки - конец`)
          : t(`Days of ${card.id}: ${words}. Arrows move them, Shift with arrows moves the end`, `Дни ${card.id}: ${words}. Стрелки двигают, Shift и стрелки - конец`)
      }
      style={span(x, wide)}
      onPointerDown={(e) => {
        e.stopPropagation();
        hands.takeDays(e, card, (e.target as Element).getAttribute('data-edge') === 'from' ? 'from' : begun || (e.target as Element).hasAttribute('data-edge') ? 'to' : 'whole');
      }}
      onKeyDown={(e) => hands.daysByKeys(e, card)}
    >
      {begun ? null : <i data-edge="from" />}
      {face}
      <i data-edge="to" />
    </button>
  );
}

/** One square for a card: what is accepted, what waits for the human, what is in work, what has not begun. Of many cards only the numbers. */
const MANY = 12;
export function Squares({ cards, tried = false }: { readonly cards: readonly Card[]; readonly tried?: boolean }) {
  if (cards.length === 0) return null;
  const of = { done: cards.filter((c) => isAccepted(c.stage)).length, waits: cards.filter((c) => c.stage === 'verify').length, idle: cards.filter((c) => c.stage === 'inbox').length };
  const work = cards.length - of.done - of.waits - of.idle;
  const words = [
    t(`Accepted ${of.done} of ${cards.length}`, `Принято ${of.done} из ${cards.length}`),
    ...(of.waits > 0 ? [t(`waiting to be accepted: ${of.waits}`, `ждут приёмки: ${of.waits}`)] : []),
    ...(work > 0 ? [t(`in work: ${work}`, `в работе: ${work}`)] : []),
    ...(of.idle > 0 ? [t(`not begun: ${of.idle}`, `не начаты: ${of.idle}`)] : []),
  ].join(', ');
  if (cards.length > MANY) {
    return (
      <span title={words} data-tried={tried ? '' : undefined}>
        {t(`${of.done} of ${cards.length}`, `${of.done} из ${cards.length}`)}
      </span>
    );
  }
  const looks = [...Array<string>(of.done).fill('done'), ...Array<string>(of.waits).fill('waits'), ...Array<string>(work).fill('work'), ...Array<string>(of.idle).fill('idle')];
  return (
    <span role="img" aria-label={words} title={words} className={styles.squares} data-tried={tried ? '' : undefined}>
      {looks.map((look, i) => (
        <i key={i} data-look={look} />
      ))}
    </span>
  );
}

/** Whether it will be ready in time, in one word. */
export const Word = ({ verdict }: { readonly verdict: Verdict | null }) =>
  verdict === null ? null : (
    <span className={styles.verdict} data-tone={verdict.tone} title={verdict.hint || undefined}>
      {verdict.text}
    </span>
  );

export interface GroupProps {
  readonly stop: Stop;
  readonly sheet: Sheet;
  readonly said: Forecast | undefined;
  readonly verdict: Verdict | null;
  /** What would help it, while nothing is in the hand. */
  readonly steps: readonly Step[];
  /** Where it stands: a day that is tried counts. */
  readonly day: string;
  /** That day in the table, and where it is written. */
  readonly text: string;
  readonly side: Side;
  /** It is moved now, or goes along with the one that is. */
  readonly moved: 'held' | 'along' | undefined;
  /** Where the way comes from; `null`: it passes by. `up`: from a milestone, and not from the first day of its work. */
  readonly from: number | null;
  readonly up: boolean;
  /** The way goes on from here. */
  readonly on: boolean;
  readonly open: boolean;
  /** The accepted cards are unfolded too, where they are one row. */
  readonly openAccepted: boolean;
  /** The days of its cards that are tried now, and those the layout gives to the others. */
  readonly plans: ReadonlyMap<string, Days>;
  readonly laid: ReadonlyMap<string, Laid>;
  /** The card in the hand, when it is of this milestone; when it would leave it, and when it would come to it. */
  readonly away: Card | null;
  readonly leaving: Card | null;
  readonly coming: Card | null;
  /** The card at which the one in the hand would stand. */
  readonly mark: { readonly id: string; readonly low: boolean } | null;
  /** The name of the milestone or of one of its cards is written anew: which one. */
  readonly naming: string | null;
  /** The field for a new card is open. */
  readonly adding: boolean;
  readonly held: (card: string) => boolean;
  readonly copied: boolean;
  readonly does: Does;
  readonly hands: Hands | null;
}

export const Group = memo(function Group({ stop, sheet, said, verdict, steps, day, text, side, moved, from, up, on, open, openAccepted, plans, laid, away, leaving, coming, mark, naming, adding, held, copied, does, hands }: GroupProps) {
  const { m, parts, standing, cards } = stop;
  const { axis, today } = sheet;
  const [goes, kind, x] = [goesOn(m), kindOf(standing, said), xOf(axis, day)];
  const root = useRef<HTMLDivElement>(null);
  // On the lines themselves and not on the group: the browser would count the style of everything in it anew, on every step of the hand.
  useLayoutEffect(() => root.current?.querySelectorAll<HTMLElement>('[data-timeline-at]').forEach((el) => el.style.setProperty('--at', `${x}px`)));
  const line = LINES[goes && day < today ? 'passed' : 'ahead'];

  const all = [...parts.accepted, ...parts.open].filter((c) => c.id !== leaving?.id);
  const date = <Day stop={stop} kind={kind} day={day} text={text} side={side} x={x} today={today} said={said} moved={moved} hands={goes ? hands : null} />;
  const canUnfold = cards.length > 0 || (goes && hands !== null);
  const again = isAgain(stop);

  return (
    <div ref={root} role="rowgroup" data-timeline-group={m.id} data-kind={kind} data-open={open ? '' : undefined}>
      <div role="row" className={styles.row} data-stop="" data-goes={goes ? '' : undefined} data-drop={coming ? '' : undefined}>
        <div role="rowheader" className={styles.title} onDoubleClick={hands ? () => hands.rename(m.id) : undefined}>
          {naming === m.id && hands ? (
            <NameField
              label={t('What will be ready', 'Что будет готово')}
              title={m.title}
              onDone={(title) => {
                hands.rename(null);
                if (title !== null) hands.renamed(m.id, title);
              }}
            />
          ) : canUnfold ? (
            <button type="button" className={styles.fold} aria-expanded={open} title={m.title} onClick={() => does.fold(m.id)} onKeyDown={hands ? (e) => (e.key === 'F2' ? hands.rename(m.id) : undefined) : undefined}>
              <Chevron open={open} />
              <span className={styles.name}>{m.title}</span>
            </button>
          ) : (
            <span className={styles.fold} data-bare="" title={m.title}>
              <span className={styles.name}>{m.title}</span>
            </span>
          )}
        </div>
        <div role="cell">
          <Squares cards={coming === null ? all : [...all, coming]} tried={coming !== null || leaving !== null} />
        </div>
        <div role="cell">
          {again ? (
            <span className={styles.verdict} data-tone="strong">
              {againWords(parts.open.length)}
            </span>
          ) : standing === 'accepted' && hands !== null ? (
            <CtbButton variant="secondary" size="sm" onPress={() => hands.reach(m)}>
              {t('Reached', 'Точка пройдена')}
            </CtbButton>
          ) : (
            <Word verdict={verdict} />
          )}
        </div>
        <Scale sheet={sheet} edge={isOut(side) ? date : null}>
          <Way from={from} up={up} to={x} on={on} m={m} hands={goes ? hands : null} />
          {goes && !open ? <WholeBar parts={parts} said={said} laid={laid} sheet={sheet} /> : null}
          {goes ? <Lane said={said} due={x} axis={axis} today={today} open={parts.open.length} isFolded={!open} /> : null}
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
      {open && steps.length > 0 && hands !== null ? <Steps m={m} steps={steps} line={line} sheet={sheet} hands={hands} /> : null}
      {open || again ? <Caption stop={stop} day={day} line={line} sheet={sheet} held={held} lead={hands !== null} isEven={parts.open.some((c) => laid.get(c.id)?.kind === 'even')} /> : null}
      {open ? <Cards stop={stop} due={goes ? day : undefined} line={line} openAccepted={openAccepted} plans={plans} laid={laid} away={away?.id} mark={mark} naming={naming} sheet={sheet} does={does} hands={hands} /> : null}
      {open && goes && hands !== null ? (
        <div role="row" className={styles.row} data-add="">
          <div role="cell" className={styles.title}>
            <QuickAdd fields={{ milestone: m.id }} label={t('New', 'Новая')} isOpen={adding} onOpen={(is) => hands.newCard(is ? m.id : null)} />
            {adding ? null : (
              <CtbButton variant="quiet" size="sm" data-timeline-choose={m.id} onPress={() => hands.choose(m)}>
                {t('Choose on the board…', 'Выбрать с доски…')}
              </CtbButton>
            )}
          </div>
          <div role="cell" />
          <div role="cell" />
          <Scale sheet={sheet}>
            <Due passed={line.passed} />
          </Scale>
          <div role="cell" />
        </div>
      ) : null}
    </div>
  );
});
/** The same two objects always: the rows under a milestone are not drawn anew because of them. */
const LINES = { passed: { passed: true }, ahead: { passed: false } } as const;

/** How much is left by the date, and what waits or stands still. */
const Caption = memo(function Caption({ stop, day, line, sheet, held, lead, isEven }: { readonly stop: Stop; readonly day: string; readonly line: { readonly passed: boolean }; readonly sheet: Sheet; readonly held: (card: string) => boolean; readonly lead: boolean; readonly isEven: boolean }) {
  const { m, parts } = stop;
  const [left, by, facts] = [parts.open.length, dayLong(day, sheet.today), factsOf(stop, lead, held)];
  const words = !goesOn(m) ? '' : left === 0 && parts.accepted.length === 0 ? t(`Nothing is chosen for ${by} yet`, `К ${by} ещё ничего не выбрано`) : left === 0 ? t(`By ${by}: all accepted`, `К ${by} всё принято`) : isEven ? t(`By ${by} accept ${left} more. The days are shared evenly, no forecast yet`, `К ${by} нужно принять ещё ${left}. Дни пока поровну, это не прогноз`) : t(`By ${by} accept ${left} more, in this order`, `К ${by} нужно принять ещё ${left}, по порядку`);
  if (words === '' && facts.waits === '' && facts.still === '') return null;
  return (
    <div role="row" className={styles.row} data-caption="">
      <div role="cell" aria-colspan={3} className={styles.facts}>
        {[words, facts.waits, facts.still].filter((x) => x !== '').map((x, i) => (
          <span key={i}>{x}</span>
        ))}
      </div>
      <Scale sheet={sheet}>{goesOn(m) ? <Due passed={line.passed} /> : null}</Scale>
      <div role="cell" />
    </div>
  );
});

/** What would help: each step with the word and the forecast after it. A press does it. */
const Steps = memo(function Steps({ m, steps, line, sheet, hands }: { readonly m: Milestone; readonly steps: readonly Step[]; readonly line: { readonly passed: boolean }; readonly sheet: Sheet; readonly hands: Hands }) {
  const { axis, today } = sheet;
  return (
    <>
      <div role="row" className={styles.row} data-help="head">
        <div role="cell" className={styles.title}>
          {t('What would help', 'Что поможет успеть')}
        </div>
        <div role="cell" />
        <div role="cell" />
        <Scale sheet={sheet}>
          <Due passed={line.passed} />
        </Scale>
        <div role="cell" />
      </div>
      {steps.map((step) => (
        <div key={step.kind} role="row" className={styles.row} data-help="step" data-timeline-step={step.kind} onClick={(e) => ((e.target as Element).closest('button') ? undefined : hands.help(m, step))}>
          <div role="rowheader" className={styles.title}>
            <button type="button" className={styles.step} title={step.text} onClick={() => hands.help(m, step)}>
              <span className={styles.name}>{step.text}</span>
            </button>
          </div>
          <div role="cell" />
          <div role="cell">
            <span className={styles.verdict} title={step.verdict?.hint}>
              {step.verdict?.text}
            </span>
          </div>
          <Scale sheet={sheet}>
            <Due passed={line.passed} />
            <Lane said={step.forecast} due={xOf(axis, step.due)} axis={axis} today={today} open={1} helps />
            {step.kind === 'shift' ? <span className={styles.node} data-moved="held" style={at(xOf(axis, step.due))} /> : null}
          </Scale>
          <div role="cell" />
        </div>
      ))}
    </>
  );
});

/** Apart from the row of their milestone, which is drawn with every day it passes. */
const Cards = memo(function Cards({ stop: { m, cards }, due, line, openAccepted, plans, laid, away, mark, naming, sheet, does, hands }: {
  readonly stop: Stop;
  readonly due: string | undefined;
  readonly line: { readonly passed: boolean };
  readonly openAccepted: boolean;
  readonly plans: ReadonlyMap<string, Days>;
  readonly laid: ReadonlyMap<string, Laid>;
  readonly away: string | undefined;
  readonly mark: { readonly id: string; readonly low: boolean } | null;
  readonly naming: string | null;
  readonly sheet: Sheet;
  readonly does: Does;
  readonly hands: Hands | null;
}) {
  const { accepted, rest } = foldedOf(cards);
  const goes = goesOn(m);
  let turn = 0;
  const row = (card: Card) => (
    <CardRow
      key={card.id}
      card={card}
      turn={isAccepted(card.stage) ? null : (turn += 1)}
      line={goes ? line : undefined}
      due={due}
      planned={plans.get(card.id) ?? card.planned}
      laid={laid.get(card.id)}
      away={away === card.id}
      mark={mark?.id === card.id ? (mark.low ? 'low' : 'top') : undefined}
      naming={naming === card.id}
      sheet={sheet}
      does={does}
      hands={hands}
    />
  );
  return (
    <>
      {accepted.length > 0 ? <FoldRow row={acceptedOf(m.id)} title={t('Accepted:', 'Принято:')} count={accepted.length} open={openAccepted} inner line={goes ? line : undefined} sheet={sheet} does={does} /> : null}
      {openAccepted ? accepted.map(row) : null}
      {rest.map(row)}
    </>
  );
});

/** The way in the row of a milestone: it comes down from the one before, goes to the date, and down to the next one. It is taken in the hand like the node. */
function Way({ from, up, to, on, m, hands }: { readonly from: number | null; readonly up: boolean; readonly to: number; readonly on: boolean; readonly m: Milestone; readonly hands: Hands | null }) {
  return (
    <>
      {from !== null && up ? <i className={styles.up} style={at(from)} /> : null}
      {from !== null && to > from ? <i className={styles.track} data-timeline-take={hands ? '' : undefined} style={span(from, to - from)} onPointerDown={hands ? (e) => (e.pointerType === 'touch' ? undefined : hands.takeNode(e, m)) : undefined} /> : null}
      {/* A date in the hand may stand before the one it comes after. */}
      {from !== null && to < from ? <i className={styles.track} style={span(to, from - to)} /> : null}
      {on ? <i className={styles.out} style={at(to)} /> : null}
    </>
  );
}

/** A folded milestone in one bar, what its cards show when they are seen: from the first day of work to the forecast, or to the last card when it stands further. */
function WholeBar({ parts, said, laid, sheet: { axis, today, now } }: { readonly parts: Parts; readonly said: Forecast | undefined; readonly laid: ReadonlyMap<string, Laid>; readonly sheet: Sheet }) {
  const { began, ended, ahead, isFar, isEven } = wholeOf(parts, said, laid, today);
  const [start, stop] = [began === undefined ? now : Math.min(now, xOf(axis, began)), ended === undefined ? now : Math.min(now, xOf(axis, ended))];
  const since = began === undefined ? t('Not begun yet', 'Ещё не начата') : t(`In work since ${dayLong(began, today)}`, `В работе с ${dayLong(began, today)}`);
  const bar = () => {
    if (ahead === undefined) return null;
    const from = ahead.from === today ? now : Math.max(now, spanOf(axis, ahead.from, ahead.from).x);
    const last = spanOf(axis, ahead.to, ahead.to);
    // The band of the forecast begins in the middle of its day. Further than the count goes there is no day to end on: the bar goes out of the scale.
    const end = isFar ? Math.round(axis.days * axis.px) : ahead.to === said?.likely ? xOf(axis, ahead.to) : last.x + last.wide;
    const until = isFar ? t('more than two months ahead', 'дальше двух месяцев') : dayLong(ahead.to, today);
    const words = [since, t(`The last of its cards: ${until}`, `Последняя карточка: ${until}`), ...(isEven ? [evenWords()] : [])].join('. ');
    return end > from ? <i className={styles.whole} data-even={isEven ? '' : undefined} title={words} style={span(from, end - from)} /> : null;
  };
  return (
    <>
      {stop > start ? <i className={styles.whole} data-worked="" title={since} style={span(start, stop - start)} /> : null}
      {bar()}
    </>
  );
}

/** Between the band and its words. */
const GAP = 6;
/** The forecast under the date: where it ends, and what is left until the date or missing after it. */
export function Lane({ said, due, axis, today, open, helps = false, words = true, isFolded = false }: { readonly said: Forecast | undefined; readonly due: number; readonly axis: Axis; readonly today: string; readonly open: number; readonly helps?: boolean; readonly words?: boolean; /** The bar of the whole milestone lies before the band, up to it. */ readonly isFolded?: boolean }) {
  if (said === undefined || said.likely === null) return null;
  const [a, b] = [xOf(axis, said.likely), said.safe === null ? Math.round(axis.days * axis.px) : xOf(axis, said.safe)];
  const wide = Math.max(8, b - a);
  const [text, tone] = [bandWords(said, today), helps ? 'helps' : said.late ? 'late' : undefined];
  // On the side where the dots to the date are not.
  const isLeft = !isFolded && a + wide < due && a > widthOf(text) + 2 * GAP;
  const gap = a > due ? (isFolded ? null : span(due, a - due)) : a + wide < due ? span(a + wide, due - a - wide) : null;
  return (
    <>
      {gap ? <i className={styles.gap} data-tone={a > due ? tone : undefined} style={gap} /> : null}
      <i className={styles.band} data-tone={tone} title={forecastWords(said, open, today)} style={span(a, wide)} />
      {words ? (
        <span className={styles.bandWords} data-tone={tone} style={isLeft ? { insetInlineEnd: `calc(100% - ${a - GAP}px)` } : at((said.safe === null ? a + 8 : a + wide) + GAP + (helps && due === b ? 8 : 0))} data-over={said.safe === null ? '' : undefined}>
          {text}
        </span>
      ) : null}
    </>
  );
}

/** A first date nearer than this is under the node itself. */
const NEAR = 20;
const sizeOfWork = ({ parts }: Stop): number => parts.open.length + parts.accepted.length;

/** The node, and the first date it was moved from. */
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
  const { m, parts, board } = stop;
  const first = firstOf(m, day, axis);
  const [a, b] = side === 'left' ? [x - sizeOf(m, text), x] : [x, x + sizeOf(m, text)];
  // Nobody reads it while the day is another one with every step.
  const words = moved ? undefined : nodeWords(m, day, said, parts.open.length, today);
  const look = { 'data-kind': kind, 'data-moved': moved };
  return (
    <>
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
          onClick={(e) => hands.ask(m, e.currentTarget)}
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
      onClick={hands ? (e) => hands.ask(m, e.currentTarget) : undefined}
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
