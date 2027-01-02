// What was done here and how it is taken back. Every act of the page is a list of commands, and the board as it was says what would bring it back. The history of a date stays honest: a
// move that somebody was told the cause of is not wiped by a button (backOf gives null), and neither is what cannot come back as it was.
import type { Board, StageId } from '../../domain/board.ts';
import { milestoneOf } from '../../domain/board.ts';
import { isBegun, plansAlong } from '../../domain/timeline.ts';
import type { PlannedCardDays, TimelineChange } from '../../domain/timeline.ts';

export type Command =
  | { readonly kind: 'timeline'; readonly change: TimelineChange }
  | { readonly kind: 'card'; readonly id: string; readonly patch: { readonly title?: string; readonly milestone?: string | null } }
  /** Another place in its own column. */
  | { readonly kind: 'place'; readonly id: string; readonly stage: StageId; readonly before: string | null };

/** What was done, and what takes it back; the last thing first. */
export interface Done {
  readonly go: readonly Command[];
  readonly back: readonly Command[];
}

const daysNow = (board: Board, ids: readonly string[]): PlannedCardDays[] =>
  ids.flatMap((id) => {
    const card = board.cards.find((c) => c.id === id);
    return card === undefined ? [] : [{ id, ...card.planned }];
  });
const timeline = (change: TimelineChange): Command => ({ kind: 'timeline', change });

/** What brings the board back to what it is now, once the command is done; `null`: nothing does. `made`: the milestone it has made. */
export function backOf(board: Board, command: Command, today: string, made?: string): readonly Command[] | null {
  if (command.kind === 'card') {
    const card = board.cards.find((c) => c.id === command.id);
    if (card === undefined) return null;
    const { title, milestone } = command.patch;
    return [{ kind: 'card', id: card.id, patch: { ...(title === undefined ? {} : { title: card.title }), ...(milestone === undefined ? {} : { milestone: card.milestone ?? null }) } }];
  }
  if (command.kind === 'place') {
    const column = board.cards.filter((c) => c.stage === command.stage);
    const at = column.findIndex((c) => c.id === command.id);
    return at < 0 ? null : [{ ...command, before: column[at + 1]?.id ?? null }];
  }
  const { change } = command;
  if (change.do === 'shift') {
    if (change.cause !== undefined || change.moves.some((x) => milestoneOf(board, x.id)?.pinned)) return null;
    // The days of the cards came back as they were, and not only by as many days: some of them had stopped at today.
    const days = daysNow(board, plansAlong(board, change.moves, today).map((x) => x.card.id));
    return [timeline({ do: 'shift', moves: change.moves.map(({ id, from, to }) => ({ id, from: to, to: from })) }), ...(days.length > 0 ? [timeline({ do: 'plan', cards: days })] : [])];
  }
  if (change.do === 'plan') return [timeline({ do: 'plan', cards: daysNow(board, change.cards.map((c) => c.id)) })];
  if (change.do === 'add') return made === undefined ? null : [timeline({ do: 'remove', id: made })];
  if (!('id' in change)) return null;
  const m = milestoneOf(board, change.id);
  if (m === undefined) return null;
  if (change.do === 'reach' || change.do === 'cancel') return [timeline({ do: 'reopen', id: m.id })];
  // Reached once more it would be reached today, and not on its own day.
  if (change.do === 'reopen') return m.cancelled ? [timeline({ do: 'cancel', id: m.id, reason: m.cancelled.reason })] : null;
  if (change.do !== 'edit' || change.pinned === false) return null; // it would be pinned from today, and forget the first date
  const all = [...board.cards, ...board.archive];
  const from = new Map<string | null, string[]>();
  for (const id of change.add ?? []) {
    const was = all.find((c) => c.id === id)?.milestone ?? null;
    if (was !== m.id) from.set(was, [...(from.get(was) ?? []), id]);
  }
  const taken = (change.take ?? []).filter((id) => all.find((c) => c.id === id)?.milestone === m.id);
  const own = { ...(change.title === undefined ? {} : { title: m.title }), ...(change.pinned && !m.pinned ? { pinned: false } : {}), ...(taken.length > 0 ? { add: taken } : {}), ...(from.has(null) ? { take: from.get(null) as string[] } : {}) };
  const others = [...from].flatMap(([id, add]) => (id === null ? [] : [timeline({ do: 'edit', id, add })]));
  return [...others, ...(Object.keys(own).length > 0 ? [timeline({ do: 'edit', id: m.id, ...own })] : [])];
}

/**
 * A step back as far as the board still takes it. Days that are over cannot be planned again, and one such card in the list would keep all the others from coming back. `lost`: the
 * cards that stay without their days. When nothing of the step is left, it is sent as it was, and the board says why.
 */
export function backNow(board: Board, back: readonly Command[], today: string): { readonly go: readonly Command[]; readonly lost: readonly string[] } {
  const lost: string[] = [];
  const go = back.flatMap((c): Command[] => {
    if (c.kind !== 'timeline' || c.change.do !== 'plan') return [c];
    const cards = c.change.cards.flatMap((x) => {
      const card = board.cards.find((k) => k.id === x.id);
      if (card === undefined || x.from === undefined || x.to === undefined) return [x];
      if (x.to < today) return lost.push(x.id), [];
      // The first day may stay behind only where it stands there already; a date that comes back with it moves the days of the card first.
      const stands = isBegun(card) || (back.length === 1 && x.from === card.planned?.from);
      return [x.from < today && !stands ? { ...x, from: today } : x];
    });
    return cards.length > 0 ? [timeline({ do: 'plan', cards })] : [];
  });
  return go.length > 0 ? { go, lost } : { go: back, lost: [] };
}
