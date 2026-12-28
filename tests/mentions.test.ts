// "Merged into t323": the trash shows which card that is.
import { describe, expect, it } from 'vitest';
import type { Card } from '../src/domain/board';
import { cardsNamedIn } from '../src/domain/mentions';

const card = (id: string, ref?: string) => ({ id, source: ref === undefined ? null : { system: 'old', ref } }) as unknown as Card;
const board = (cards: Card[], trash: Card[] = []) => ({ cards, archive: [], trash }) as unknown as Parameters<typeof cardsNamedIn>[1];
const ids = (text: string, b: ReturnType<typeof board>) => cardsNamedIn(text, b, 'shop').map((c) => c.id);

describe('cards named in a reason', () => {
  const kept = [card('K-012', 't12'), card('K-013', 't13'), card('K-014', 't14'), card('K-020', 't99')];

  it('by the number of the board, with the project or without, once each', () => {
    const b = board([card('K-012'), card('K-013')], [card('K-030')]);
    expect(ids('see K-012, t_shop_13 and K-030; K-012 again; t_billing_12; K-777', b)).toEqual(['K-012', 'K-013', 'K-030']);
  });

  it('by the old number, and by the same number when the imported cards kept theirs', () => {
    const b = board([...kept, card('K-323')]);
    expect(ids('merged into t323 (phone), was t99; (t12)', b)).toEqual(['K-323', 'K-020', 'K-012']);
  });

  it('also when they came from a sheet of Excel, whose name stands before the number', () => {
    const b = board([card('K-012', 'Works, t12'), card('K-013', 'Works, t13'), card('K-014', 'Works, t14'), card('K-020', 'Works, t99'), card('K-021', 'Part12'), card('K-323')]);
    expect(ids('merged into t323 (phone), was t99; (t12)', b)).toEqual(['K-323', 'K-020', 'K-012']);
  });

  it('an old number of a card that came under another one is not mixed up with it', () => {
    expect(ids('t20', board(kept))).toEqual([]);
  });

  it('where the numbers were not kept, a bare t5 is just a word; so is a part of a word', () => {
    expect(ids('a t5 machine', board([card('K-005'), card('K-006', 'JIRA-1')]))).toEqual([]);
    expect(ids('part12, t12x, a-t12, t12-b', board(kept))).toEqual([]);
  });
});
