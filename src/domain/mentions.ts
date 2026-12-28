// The cards a short text speaks of: "merged into t323" says nothing until you see what t323 is.
import type { Board, Card } from './board';
import { cardIdOf, recordInline } from './record';

const OLD_NUMBER = /(?<![\w-])t(\d+)(?![\w-])/g;
/** The number a card had before the board: "t12", or "Works, t12" when it came from a sheet of Excel. */
const oldNumber = (c: Card): string => /(?:^|, )(t\d+)$/.exec(c.source?.ref ?? '')?.[1] ?? '';
/** So many cards must have kept their old number before a bare `t5` is read as a card and not as a word. */
const PROOF = 3;

/**
 * Cards of this board named in the text: K-104, t_shop_104 of its own project, and the numbers the tasks had before the
 * board. An old number is found by `source.ref`; and when the imported cards kept their numbers (t12 became K-012), a
 * later task spoken of as t323 is K-323.
 */
export function cardsNamedIn(text: string, board: Pick<Board, 'cards' | 'archive' | 'trash'>, tenant: string): Card[] {
  const all: Card[] = [...board.cards, ...board.archive, ...board.trash];
  const byId = new Map(all.map((c) => [c.id, c]));
  const numbered = all.filter((c) => oldNumber(c) !== '');
  const byOld = new Map(numbered.map((c) => [oldNumber(c), c]));
  const kept = numbered.filter((c) => cardIdOf(oldNumber(c).slice(1)) === c.id).length;
  const sameNumbers = kept >= PROOF && kept > numbered.length / 2;

  const found: (Card | undefined)[] = [];
  for (const part of recordInline(text)) {
    if (part.kind === 'task' && (part.project ?? tenant) === tenant) found.push(byId.get(part.id));
    if (part.kind !== 'text' && part.kind !== 'strong') continue;
    for (const [ref, digits] of part.text.matchAll(OLD_NUMBER)) {
      const same = sameNumbers ? byId.get(cardIdOf(digits ?? '')) : undefined;
      // A card that came with another old number is not the one meant.
      found.push(byOld.get(ref) ?? (same?.source ? undefined : same));
    }
  }
  return [...new Set(found.filter((c): c is Card => c !== undefined))];
}
