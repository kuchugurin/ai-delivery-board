// While a person decides about a card, agents write to the others. A board that is a folder compares the version of the whole file, so what the
// person sends is late every time. The fresh board comes with the refusal, and the page looks at the card itself: nothing new on it, and the
// decision goes once more; something new, and the person is told what, before anything is decided.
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
 * The open card as the person knows it: as they opened it, with what they have written since and what they have been told. The page reads the board again every
 * half a minute without a word, so what stands on the screen is not yet what was read.
 */
export class Known {
  #card: Card | null = null;

  /** The window stands on this card; `null`: it is closed. */
  open(id: string | null, board: Board | null): void {
    if (id === null) this.#card = null;
    else if (this.#card?.id !== id) this.#card = board?.cards.find((c) => c.id === id) ?? null;
  }

  /** What a decision is made on. Work is accepted or sent back as it was read, and that may have been a while ago; any other move is about the card on the screen. */
  seen(card: Card | undefined): Card | undefined {
    return card?.stage === 'verify' && this.#card?.id === card.id ? this.#card : card;
  }

  /** What they have just written themselves is no news to them. */
  wrote(id: string, fields: readonly string[], board: Board | null): void {
    const now = board?.cards.find((c) => c.id === id);
    if (now !== undefined && this.#card?.id === id) this.#card = { ...this.#card, ...Object.fromEntries(fields.map((k) => [k, now[k as keyof Card]])) };
  }

  /** The news about a card since it was `seen`. They are told once: after that the person knows it so. */
  tell(seen: Card, board: Board): News | null {
    const news = newsFor(seen, board);
    if (news !== null && this.#card?.id === news.card.id) this.#card = news.card;
    return news;
  }
}
