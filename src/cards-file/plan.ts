// What will become of the cards of a file on this board, told before anything is written: which are there already, where each will stand and what the
// rules refuse. The rules are asked on a copy, one card after another, so the board later says the same. A pure module with no I/O and no clock.
import { ACCEPTED_STAGES, HUMAN_GATE, LIMITS, Refusal, importCards, moveCard } from '../domain/board';
import type { Board, Card, CardInput, ImportedCard, StageId } from '../domain/board';
import { t } from '../i18n';
import { numberIn } from './cards';
import type { FileCard } from './cards';

const plainTitle = (x: string): string => x.toLowerCase().split(/\s+/).join(' ');

/** For every card of the file: the one that is here already. It came from the same line of the same file, or it is called the same. */
export function already(board: Board, cards: readonly FileCard[]): ReadonlyMap<number, string> {
  const all: readonly Card[] = [...board.cards, ...board.archive, ...board.trash];
  const titles = new Map(all.map((c) => [plainTitle(c.title), c.id]));
  const sources = new Map(all.flatMap((c) => (c.source ? [[`${c.source.system}\n${c.source.ref}`, c.id]] : [])));
  // A table taken away from this very board: the number and the day agree, and the title may have changed since.
  const numbers = new Map(all.map((c) => [`${c.id} ${c.date}`, c.id]));
  const found = new Map<number, string>();
  for (const { row, number, fields } of cards) {
    const id = titles.get(plainTitle(fields.title)) ?? (fields.source ? sources.get(`${fields.source.system}\n${fields.source.ref}`) : undefined) ?? numbers.get(`${number} ${fields.date ?? ''}`);
    if (id) found.set(row, id);
  }
  return found;
}
export const isAcceptedIn = (card: FileCard): boolean => ACCEPTED_STAGES.includes(card.stage);

export interface Step {
  /** The number it will get; `null`: it cannot be brought. */
  readonly id: string | null;
  readonly stage: StageId;
  /** Why it cannot be brought, or why it will not stand where the file says. */
  readonly why: string | null;
}
export interface Plan {
  readonly steps: ReadonlyMap<number, Step>;
  /** What goes to the board, in the order of the file. */
  readonly send: readonly ImportedCard[];
}
/** `chosen`: the rows of the file a person has ticked. */
export function planOf(board: Board, cards: readonly FileCard[], chosen: ReadonlySet<number>, now: string): Plan {
  const copy = structuredClone(board);
  const here = already(board, cards);
  // What a number of the file is called on the board.
  const names = new Map(cards.flatMap((c) => (here.has(c.row) && !chosen.has(c.row) && c.number ? [[numberIn(c.number), here.get(c.row) as string]] : [])));
  const steps = new Map<number, Step>();
  const send: ImportedCard[] = [];
  /** The numbers of the cards that go, in their order: the board gives them out itself, so a card points at the place of another. */
  const ids: string[] = [];
  for (const card of cards) {
    if (!chosen.has(card.row)) continue;
    const fixes = card.fixes === '' ? undefined : names.get(numberIn(card.fixes));
    const lost = card.fixes !== '' && fixes === undefined ? t(`Fixes No. ${card.fixes} of the file.`, `Исправляет № ${card.fixes} из файла.`) : '';
    const fields: CardInput = { ...card.fields, ...(fixes ? { fixes } : {}), ...(lost ? { record: [card.fields.record, lost].filter(Boolean).join('\n\n') } : {}) };
    try {
      if (send.length >= LIMITS.imported) throw new Refusal('invalid_import', t(`No more than ${LIMITS.imported} at once: import the rest after these.`, `За один раз не больше ${LIMITS.imported}: остальные - следующим заходом.`));
      const made = importCards(copy, [fields], now, HUMAN_GATE)[0] as Card;
      let [stage, why]: [StageId, string | null] = ['inbox', null];
      if (isAcceptedIn(card)) why = t('Accepted in the file. On the board a person accepts it, so it comes to Inbox.', 'В файле принята. На доске работу принимает человек, поэтому она встанет в Inbox.');
      else if (card.stage !== 'inbox') {
        try {
          stage = moveCard(copy, made.id, card.stage, null, now, HUMAN_GATE).stage;
        } catch (e) {
          if (!(e instanceof Refusal)) throw e;
          why = t(`Comes to Inbox. ${e.message}`, `Встанет в Inbox. ${e.message}`);
        }
      }
      steps.set(card.row, { id: made.id, stage, why });
      const { fixes: target, ...sent } = fields;
      const place = target ? ids.indexOf(target) : -1;
      send.push({ ...sent, ...(target ? { fixes: place < 0 ? target : place } : {}), ...(stage === 'inbox' ? {} : { stage }) });
      ids.push(made.id);
      if (card.number) names.set(numberIn(card.number), made.id);
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      // The title stands beside it.
      steps.set(card.row, { id: null, stage: 'inbox', why: e.message.replace(/^"[^\n]*?": /, '') });
    }
  }
  return { steps, send };
}
