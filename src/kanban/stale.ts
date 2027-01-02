// While a person decides about a card, agents write to the others. A board that is a folder compares the version of the whole file, so what the
// person sends is late every time. The fresh board comes with the refusal, and the page looks at the card itself: nothing new on it, and the
// decision goes once more; something new, and the person is told what, before anything is decided. A server compares card by card, but it cannot know that the
// page has read the board again since the card was opened, so there it is the page that says it too.
import { ApiError } from '../api/client';
import type { Board, Card } from '../domain/board';
import { t } from '../i18n';
import { newsOf } from './form';

/** An agent that writes without a pause must not hold the page for ever. */
const TIMES = 5;

/** Send it, and once more while it is only late and `again` says that the decision still holds. */
export async function insist<T>(send: () => Promise<T>, again: (refusal: ApiError) => boolean): Promise<T> {
  for (let left = TIMES; ; left -= 1) {
    try {
      return await send();
    } catch (e) {
      if (left === 0 || !(e instanceof ApiError) || e.code !== 'stale_version' || !again(e)) throw e;
    }
  }
}

export interface News {
  readonly card: Card;
  /** For the person: what has changed, and that they look at it first. */
  readonly words: string;
}

/** What has changed on this card since the person saw it. `null`: nothing, or the card is gone, and then the board says so itself. */
export function newsFor(seen: Card, board: Board): News | null {
  const card = [...board.cards, ...board.archive, ...board.trash].find((c) => c.id === seen.id);
  const news = card === undefined ? [] : newsOf(seen, card);
  if (card === undefined || news.length === 0) return null;
  return { card, words: t(`The card has changed meanwhile: ${news.join(', ')}. Look at it and try again.`, `Карточку тем временем изменили: ${news.join(', ')}. Посмотрите и повторите.`) };
}

/**
 * The open cards as the person knows them: as they were opened, with what the person has written since and what they have been told. The page reads the board
 * again every half a minute without a word, so what stands on the screen is not yet what was read. Two may be open: the one that is read on the page of what
 * waits, and another one over it, opened by its number.
 */
export class Known {
  readonly #cards = new Map<string, Card>();

  /** These are open now. A card that is closed is forgotten: opened again, it is read as it is by then. */
  open(ids: readonly string[], board: Board | null): void {
    for (const id of this.#cards.keys()) if (!ids.includes(id)) this.#cards.delete(id);
    for (const id of ids) {
      const card = this.#cards.has(id) ? undefined : board?.cards.find((c) => c.id === id);
      if (card !== undefined) this.#cards.set(id, card);
    }
  }

  /** What a decision is made on. Work is accepted or sent back as it was read, and that may have been a while ago; any other move is about the card on the screen. */
  seen(card: Card | undefined): Card | undefined {
    return card?.stage === 'verify' ? (this.#cards.get(card.id) ?? card) : card;
  }

  /** What they have just written themselves is no news to them. */
  wrote(id: string, fields: readonly string[], board: Board | null): void {
    const [was, now] = [this.#cards.get(id), board?.cards.find((c) => c.id === id)];
    if (was !== undefined && now !== undefined) this.#cards.set(id, { ...was, ...Object.fromEntries(fields.map((k) => [k, now[k as keyof Card]])) });
  }

  /** The news about a card since it was `seen`. They are told once: after that the person knows it so. */
  tell(seen: Card, board: Board): News | null {
    const news = newsFor(seen, board);
    if (news !== null && this.#cards.has(news.card.id)) this.#cards.set(news.card.id, news.card);
    return news;
  }
}
