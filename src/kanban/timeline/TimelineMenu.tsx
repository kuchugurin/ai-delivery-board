// The menus of the timeline: of a milestone, of a card, of an empty day, of the whole plan. They open by the right button, by Shift+F10 and behind the three dots. Every item says
// what it will do, and one that cannot be used says why. Like the menu of a card it keeps its state to itself: opening it draws no row anew.
import { forwardRef, useCallback, useImperativeHandle, useState } from 'react';
import { CtbMenu } from '../../design-system';
import type { CtbMenuItem } from '../../design-system';
import { goesOn, isAccepted, milestoneOf, pauseOn } from '../../domain/board';
import type { Board, Card, Milestone } from '../../domain/board';
import { layoutOf } from '../../domain/outlook';
import { dayPlus, inOrder, partsOf, standingOf } from '../../domain/timeline';
import type { Move } from '../../domain/timeline';
import { t } from '../../i18n';
import { useKanban } from '../KanbanProvider';
import { withAll } from './dialogs';
import { neighbours, placeInColumn, queued } from './plan';
import type { TimelineDialog } from './TimelineDialogs';
import type { Acts } from './useActs';
import { dayLong, dayShort, daysBetween } from './words';

export type Asked = { readonly kind: 'plan' } | { readonly kind: 'milestone' | 'card'; readonly id: string } | { readonly kind: 'day'; readonly day: string };
export interface TimelineMenuHandle {
  readonly open: (asked: Asked, anchor: Element) => void;
}
export interface TimelineMenuProps {
  readonly today: string;
  /** The dates that are tried now: the cards stand by them on the screen. */
  readonly moves: readonly Move[] | undefined;
  readonly acts: Acts;
  readonly ask: (dialog: TimelineDialog) => void;
  /** The date goes to this day, as by hand. */
  readonly put: (m: Milestone, to: string) => void;
  readonly copy: (milestone: string | null) => void;
  readonly rename: (id: string) => void;
  /** A new milestone on this day. */
  readonly begin: (day: string) => void;
  readonly newCard: (m: Milestone) => void;
  readonly see: (what: 'today' | 'whole' | 'full') => void;
}

const INTO = 'into:';
const SHIFTS = { week_back: -7, week: 7, two_weeks: 14 } as const;
type ShiftId = keyof typeof SHIFTS;
/** A week from today: a frame to pull at. */
const FRAME = 6;

export const TimelineMenu = forwardRef<TimelineMenuHandle, TimelineMenuProps>(function TimelineMenu({ today, moves, acts, ask, put, copy, rename, begin, newCard, see }, ref) {
  const { board, openCardRef } = useKanban();
  const [asked, setAsked] = useState<{ readonly about: Asked; readonly anchor: Element } | null>(null);
  useImperativeHandle(ref, () => ({ open: (about, anchor) => setAsked({ about, anchor }) }), []);
  const close = useCallback(() => setAsked(null), []);
  if (board === null) return null;
  const about = asked?.about;
  const m = about?.kind === 'milestone' ? milestoneOf(board, about.id) : undefined;
  const card = about?.kind === 'card' ? board.cards.find((c) => c.id === about.id) : undefined;
  const seen = card === undefined ? board : withAll(board, moves ?? [], today);
  const items = about === undefined ? [] : about.kind === 'plan' ? ofPlan(board, today) : about.kind === 'day' ? ofDay(about.day, today) : m ? ofMilestone(board, m, today) : card ? ofCard(board, seen, card, today) : [];

  const change = acts.change;
  const act = (item: string) => {
    if (item === 'today' || item === 'whole' || item === 'full') return see(item);
    if (item === 'copy') return copy(m?.id ?? null);
    if (item === 'pause' || item === 'resume' || item === 'cancel_project') return ask({ kind: item });
    if (item === 'restore_project') return void change({ do: item });
    if (item === 'begin') return about?.kind === 'day' ? begin(about.day) : undefined;
    if (m !== undefined) {
      if (item in SHIFTS) put(m, dayPlus(m.due, SHIFTS[item as ShiftId]));
      else if (item === 'shift' || item === 'cancel' || item === 'remove' || item === 'cards' || item === 'log') ask({ kind: item, id: m.id });
      else if (item === 'reach' || item === 'reopen') void change({ do: item, id: m.id });
      else if (item === 'pin') void change({ do: 'edit', id: m.id, pinned: !m.pinned });
      else if (item === 'rename') rename(m.id);
      else if (item === 'new_card') newCard(m);
      else if (item === 'unplan') void change({ do: 'plan', cards: plannedOf(board, m).map(({ id }) => ({ id })) });
      return;
    }
    if (card === undefined) return;
    if (item === 'open') openCardRef(card.id);
    else if (item === 'rename') rename(card.id);
    else if (item === 'earlier' || item === 'later') {
      const place = placeBeside(board, card, item);
      if (place !== undefined) void acts.act({ kind: 'place', id: card.id, stage: card.stage, before: place });
    } else if (item === 'plan') void change({ do: 'plan', cards: [{ id: card.id, ...(laidDays(seen, card, today) ?? { from: today, to: dayPlus(today, FRAME) }) }] });
    else if (item === 'unplan') void change({ do: 'plan', cards: [{ id: card.id }] });
    else if (item === 'out') void acts.act({ kind: 'card', id: card.id, patch: { milestone: null } });
    else if (item.startsWith(INTO)) void acts.act({ kind: 'card', id: card.id, patch: { milestone: item.slice(INTO.length) } });
  };

  const label = m?.title ?? (card ? `${card.id}: ${card.title}` : about?.kind === 'day' ? dayLong(about.day, today) : t('The plan', 'План'));
  return <CtbMenu label={label} items={items} anchor={items.length > 0 ? (asked?.anchor ?? null) : null} onAction={act} onClose={close} />;
});

/** The cards of a milestone whose days a person has planned. */
const plannedOf = (board: Board, m: Milestone): Card[] => (partsOf(board).get(m.id)?.open ?? []).filter((c) => c.planned);
/** Where the layout puts a card when nobody has planned it. */
const laidOf = (board: Board, card: Card, today: string) => layoutOf({ ...board, cards: board.cards.map((c) => (c.id === card.id ? { ...c, planned: undefined } : c)) }, today).get(card.id);
function laidDays(board: Board, card: Card, today: string): { readonly from: string; readonly to: string } | undefined {
  const laid = laidOf(board, card, today);
  return laid === undefined || laid.kind === 'far' ? undefined : { from: laid.from, to: laid.to };
}
/** The open cards that stand in one queue with this one. */
const queueOf = (board: Board, card: Card): Card[] => {
  const at = milestoneOf(board, card.milestone)?.id;
  return queued(board.cards.filter((c) => !isAccepted(c.stage) && milestoneOf(board, c.milestone)?.id === at));
};
function placeBeside(board: Board, card: Card, where: 'earlier' | 'later'): string | null | undefined {
  const queue = queueOf(board, card);
  const { before, after } = neighbours(queue, card);
  const mate = where === 'earlier' ? before : after;
  if (mate === undefined) return undefined;
  const others = queue.filter((c) => c.id !== card.id);
  return placeInColumn(board, others, card, others.findIndex((c) => c.id === mate.id) + (where === 'earlier' ? 0 : 1));
}

function ofPlan(board: Board, today: string): CtbMenuItem[] {
  const isCancelled = board.timeline?.cancelled !== undefined;
  return [
    { id: 'copy', label: t('Copy the plan for a letter', 'Скопировать план для письма'), icon: 'copy', hint: t('A line for every milestone, with its day', 'Строка на каждую точку, с её днём') },
    // A cancelled project is brought back first.
    ...(isCancelled
      ? []
      : pauseOn(board, today)
        ? [{ id: 'resume', label: t('Resume the project…', 'Продолжить проект…'), icon: 'chevron-right', separated: true, hint: t('Agents start cards again, and the dates can move by the days it stood', 'Агенты снова берут карточки, а даты можно сдвинуть на дни простоя') } as const]
        : [{ id: 'pause', label: t('Pause the project…', 'Пауза проекта…'), icon: 'pause', separated: true, hint: t('Agents start nothing new until you resume it', 'Агенты не начнут ничего нового, пока не продолжите') } as const]),
    isCancelled
      ? { id: 'restore_project', label: t('Bring the project back', 'Вернуть проект'), icon: 'undo', separated: true, hint: t('Its milestones and their dates are where they were', 'Точки и их даты останутся как были') }
      : { id: 'cancel_project', label: t('Cancel the project…', 'Отменить проект…'), icon: 'close', hint: t('Nothing is deleted, and it can be brought back', 'Ничего не удаляется, проект можно вернуть') },
  ];
}

function ofDay(day: string, today: string): CtbMenuItem[] {
  const isPast = day < today;
  return [
    {
      id: 'begin',
      label: t(`New milestone on ${dayLong(day, today)}`, `Новая точка на ${dayLong(day, today)}`),
      icon: 'plus',
      isDisabled: isPast,
      hint: isPast ? t('Not possible: this day has passed', 'Нельзя: этот день уже прошёл') : t('Write what has to be ready by this day', 'Напишите, что должно быть готово к этому дню'),
    },
    { id: 'today', label: t('Show today', 'Показать сегодня'), icon: 'focus', separated: true, hint: t('The scale comes back to this day', 'Шкала вернётся к сегодняшнему дню') },
    { id: 'whole', label: t('Show the whole plan', 'Показать весь план'), icon: 'fit', hint: t('From the first milestone to the last one', 'От первой точки до последней на одном экране') },
    { id: 'full', label: t('Full screen', 'На весь экран'), icon: 'fullscreen', hint: t('The same by the key F', 'То же по клавише F') },
  ];
}

function ofMilestone(board: Board, m: Milestone, today: string): CtbMenuItem[] {
  const parts = partsOf(board).get(m.id) ?? { open: [], accepted: [] };
  const standing = standingOf(m, parts);
  const rename = { id: 'rename', label: t('Rename', 'Переименовать'), icon: 'edit', hint: t('The same as a double press on the name', 'То же, что двойное нажатие на название') } as const;
  const log = { id: 'log', label: t('How it moved', 'Как двигали'), icon: 'scroll', isDisabled: m.shifts.length === 0, hint: m.shifts.length === 0 ? t('The date has never moved', 'Дату ещё не двигали') : t('Every move of this date: when, how far and why', 'Все сдвиги этой даты: когда, на сколько и почему') } as const;
  const letter = { id: 'copy', label: t('Copy for a letter', 'Скопировать для письма'), icon: 'copy', hint: t('The date and why it moved, in one line', 'Дата и причина сдвига одной строкой') } as const;
  if (!goesOn(m)) {
    return [
      { id: 'reopen', label: t('Reopen', 'Вернуть в работу'), icon: 'undo', hint: m.cancelled ? t('It waits for its cards again, by its own date', 'Точка снова ждёт свои карточки к своей дате') : t('Something is missing: it is open again', 'Чего-то не хватило: точка снова открыта') },
      rename,
      log,
      letter,
    ];
  }
  const day = (n: number) => dayPlus(m.due, n);
  const item = (id: ShiftId, label: string): CtbMenuItem => {
    const to = day(SHIFTS[id]);
    return { id, label, hint: to < today ? t('Not possible: this day has passed', 'Нельзя: этот день уже прошёл') : t(`To ${dayLong(to, today)}`, `На ${dayLong(to, today)}`), isDisabled: to < today };
  };
  const idle = parts.open.filter((c) => c.stage === 'inbox').length;
  const planned = plannedOf(board, m).length;
  const canReach = standing === 'accepted' || standing === 'empty';
  return [
    ...(canReach ? [{ id: 'reach', label: t('Reached', 'Точка пройдена'), icon: 'check', hint: standing === 'accepted' ? t('All its cards are accepted, and you are content with the result', 'Все карточки приняты, результат вас устраивает') : t('It has no cards, and the result is there', 'Карточек в ней нет, а результат есть') } as const] : []),
    {
      id: 'move',
      label: t('Move the date', 'Сдвинуть дату'),
      icon: 'calendar',
      hint: idle > 0 ? t('Cards that have not begun travel with it', 'Карточки, которые ещё не начаты, поедут вместе с ней') : t('Later ones go along, except the pinned', 'Следующие точки поедут вместе, кроме закреплённых'),
      items: [item('week_back', t('A week earlier', 'На неделю раньше')), item('week', t('A week later', 'На неделю позже')), item('two_weeks', t('Two weeks later', 'На 2 недели позже')), { id: 'shift', label: t('Another day…', 'Другой день…'), hint: t('Choose it, and what goes along', 'Выбрать день и что поедет вместе') }],
    },
    { id: 'pin', label: m.pinned ? t('Unpin the date', 'Открепить дату') : t('Pin the date', 'Закрепить дату'), icon: 'pin', hint: m.pinned ? t('It moves freely again, and no cause is asked', 'Снова двигается свободно, причину не спросят') : t('You have named it to somebody: it moves only with a cause', 'Вы её кому-то назвали: сдвинуть можно только с причиной') },
    log,
    { id: 'cards', label: t('Choose cards on the board…', 'Выбрать карточки с доски…'), icon: 'list-checks', separated: true, hint: t('Tick what has to be done by this day', 'Отметить, что нужно сделать к этой дате') },
    { id: 'new_card', label: t('New card', 'Новая карточка'), icon: 'plus', hint: t('It comes here and to the board, in Inbox', 'Появится здесь и на доске, в Inbox') },
    ...(planned === 0
      ? []
      : [{ id: 'unplan', label: t('Back to the automatic days', 'Вернуть всё в раскладку'), icon: 'levels', hint: t(`Planned by hand: ${planned}. These cards will take their turn by themselves again`, `Намечено руками: ${planned}. Эти карточки снова встанут сами`) } as const]),
    { ...rename, separated: true },
    letter,
    { id: 'cancel', label: t('Cancel the milestone…', 'Отменить точку…'), icon: 'close', separated: true, hint: t('The result is not needed any more. Its cards stay, and it can be reopened', 'Результат больше не нужен. Карточки останутся, вернуть можно') },
    { id: 'remove', label: t('Remove…', 'Удалить…'), icon: 'delete', isDisabled: parts.accepted.length > 0, hint: parts.accepted.length > 0 ? t('Not possible: there is accepted work in it. It can be cancelled', 'Нельзя: в ней есть принятая работа. Её можно отменить') : t('It was a slip. Its cards stay on the board', 'Завели по ошибке. Карточки останутся на доске без точки') },
  ];
}

/** `seen`: the board as it is on the screen, with the dates that are tried. */
function ofCard(board: Board, seen: Board, card: Card, today: string): CtbMenuItem[] {
  const auto = laidDays(seen, card, today);
  const now = milestoneOf(board, card.milestone);
  const { before, after } = neighbours(queueOf(board, card), card);
  const isOpen = !isAccepted(card.stage);
  const none = t('Not possible: only cards of one stage change places, and there is none there', 'Нельзя: местами меняются карточки одной стадии, а рядом такой нет');
  const others = inOrder((board.timeline?.milestones ?? []).filter((x) => goesOn(x) && x !== now));
  // What was over before it went: only through its own menu, and there is no way back into it.
  const isLocked = now !== undefined && !goesOn(now);
  return [
    { id: 'open', label: t('Open the card', 'Открыть карточку'), icon: 'file-text' },
    ...(isOpen && now
      ? [
          { id: 'earlier', label: t('Earlier in the queue', 'Раньше в очереди'), icon: 'chevron-up', isDisabled: !before, hint: before ? t(`Before "${before.title}"`, `Встанет перед "${before.title}"`) : none, separated: true } as const,
          { id: 'later', label: t('Later in the queue', 'Позже в очереди'), icon: 'chevron-down', isDisabled: !after, hint: after ? t(`After "${after.title}"`, `Встанет после "${after.title}"`) : none } as const,
        ]
      : []),
    ...(!isOpen
      ? []
      : card.planned
        ? [
            laidOf(seen, card, today) === undefined
              ? ({ id: 'unplan', label: t('Take the planned days away', 'Убрать намеченные дни'), icon: 'calendar', hint: t('The frame goes away, the card stays', 'Рамка исчезнет, карточка останется') } as const)
              : ({ id: 'unplan', label: t('Back to the automatic days', 'Вернуть в раскладку'), icon: 'calendar', hint: t('The card takes its turn again and moves by itself', 'Карточка снова встанет по очереди и будет двигаться сама') } as const),
          ]
        : [
            auto === undefined
              ? ({ id: 'plan', label: t('Plan its days', 'Наметить дни'), icon: 'calendar', hint: t('A frame of a week from today: pull it by its edges', 'Рамка на неделю с сегодня. Дальше тяните её за края') } as const)
              : ({ id: 'plan', label: t('Keep these days', 'Закрепить эти дни'), icon: 'calendar', hint: t(`${daysBetween(auto.from, auto.to, today)}. The card stays on them, and the others stand around it`, `${daysBetween(auto.from, auto.to, today)}. Карточка останется на них, остальные встанут вокруг`) } as const),
          ]),
    { id: 'rename', label: t('Rename', 'Переименовать'), icon: 'edit', isDisabled: !isOpen, hint: isOpen ? undefined : t('Not possible: it is accepted as it is', 'Нельзя: её приняли такой, какая она есть') },
    {
      id: 'into',
      label: now ? t('Into another milestone', 'Перенести в другую точку') : t('Into a milestone', 'Добавить в точку'),
      icon: 'route',
      separated: true,
      isDisabled: others.length === 0,
      hint: others.length === 0 ? t('There is no other milestone that goes on', 'Другой точки в работе нет') : t('The card will be needed by its date', 'Карточка будет нужна к дате этой точки'),
      ...(others.length === 0 ? {} : { items: others.map((x) => ({ id: INTO + x.id, label: x.title, hint: dayShort(x.due, today) })) }),
    },
    ...(now ? [{ id: 'out', label: t('Out of the milestone', 'Убрать из точки'), icon: 'unlink', hint: isLocked ? t('There is no way back into one that is over', 'Вернуть в закрытую точку не получится') : t('It stays on the board, and is not waited for by this day', 'Останется на доске, но к этой дате её ждать не будут') } as const] : []),
  ];
}
