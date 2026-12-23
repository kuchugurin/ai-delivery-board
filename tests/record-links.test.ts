// Links in the card record: a task number opens its card, a path in `code` opens a project file, and the addresses to
// check are collected for the card on the board.
import { describe, expect, it } from 'vitest';
import { cardIdOf, checkAddressesOf, points, projectFileOf, recordBlocks, recordInline } from '../src/domain/record';

describe('a task number in a record links to its card', () => {
  it('t_<project>_<N> is card K-<N> of that project; K-<N> is on this board; the number is padded to three digits', () => {
    const parts = recordInline('see t_shop_89 (2026-01-15 …), t_billing_277 and K-104; also K-1000.');
    expect(parts.filter((p) => p.kind === 'task')).toEqual([
      { kind: 'task', text: 't_shop_89', project: 'shop', id: 'K-089' },
      { kind: 'task', text: 't_billing_277', project: 'billing', id: 'K-277' },
      { kind: 'task', text: 'K-104', project: null, id: 'K-104' },
      { kind: 'task', text: 'K-1000', project: null, id: 'K-1000' },
    ]);
    // The text between the numbers is not lost.
    expect(parts.map((p) => p.text).join('')).toBe('see t_shop_89 (2026-01-15 …), t_billing_277 and K-104; also K-1000.');
    expect(cardIdOf('5')).toBe('K-005');
    expect(recordInline('t_web_shop_5 and t_shop-admin_31').filter((p) => p.kind === 'task')).toEqual([
      { kind: 'task', text: 't_web_shop_5', project: 'web_shop', id: 'K-005' },
      { kind: 'task', text: 't_shop-admin_31', project: 'shop-admin', id: 'K-031' },
    ]);
  });

  it('a number inside bold or code is not a link; patterns without digits and hyphenated words are not numbers', () => {
    expect(recordInline('**K-104 is ready** and `t_shop_5`').some((p) => p.kind === 'task')).toBe(false);
    expect(recordInline('t_shop_N, K-0NN, OK-104, K-1').some((p) => p.kind === 'task')).toBe(false);
  });

  it('a number next to an address: the address stays an address, the number a number', () => {
    const parts = recordInline('K-260 · http://127.0.0.1:3000/x?K-1=2.');
    expect(parts.map((p) => p.kind)).toEqual(['task', 'text', 'link', 'text']);
  });
});

describe('a path in `code` links to a project file', () => {
  it('a relative path with an extension is a file; a :line tail is not part of it; a backslash becomes a slash', () => {
    expect(projectFileOf('docs/shop/ARCHITECTURE.md')).toBe('docs/shop/ARCHITECTURE.md');
    expect(projectFileOf('tmp/sketch/1-canvas.png')).toBe('tmp/sketch/1-canvas.png');
    expect(projectFileOf('src/shop/x.tsx:42')).toBe('src/shop/x.tsx');
    expect(projectFileOf('db\\backup\\a.dump')).toBe('db/backup/a.dump');
    expect(recordInline('the file `docs/a.md` and `npm test`').map((p) => p.kind)).toEqual(['text', 'file', 'text', 'code']);
  });

  it('a command, a folder, an absolute path, a way up and a name without a folder are not links', () => {
    for (const code of ['node scripts/a.mjs', 'tmp/sketch/', 'C:\\work\\x.md', '/etc/passwd', '../x.md', 'a/../b.md', 'README.md', 'npm run shop:test']) {
      expect(projectFileOf(code), code).toBeNull();
    }
  });
});

describe.each([
  { heading: 'How to check', other: 'What it is' },
  { heading: 'Как проверить', other: 'Что это' },
])('addresses to check: the "$heading" section', ({ heading, other }) => {
  it('a heading with a "where" is a section as a whole', () => {
    expect(recordBlocks(`**${heading}** · http://127.0.0.1:3000/cart`)).toEqual([{ kind: 'heading', text: heading, where: 'http://127.0.0.1:3000/cart' }]);
  });

  it('in order and without repeats: every section to check, then next and state; an address in other text is not taken', () => {
    const record = [
      `**${other}.** http://127.0.0.1:3000/about`,
      `**${heading}** · http://127.0.0.1:3000/cart`,
      '1. http://127.0.0.1:3000/step',
      `**${heading}: 2** · http://127.0.0.1:3000/pay, http://127.0.0.1:3000/cart.`,
      `**${other}** · http://127.0.0.1:3000/where`,
    ].join('\n\n');
    expect(checkAddressesOf({ record, next: 'http://127.0.0.1:3000/next', state: 'http://127.0.0.1:3000/pay http://127.0.0.1:3000/state' })).toEqual([
      'http://127.0.0.1:3000/cart',
      'http://127.0.0.1:3000/pay',
      'http://127.0.0.1:3000/next',
      'http://127.0.0.1:3000/state',
    ]);
  });

  it('a section without a "where" gives no addresses', () => {
    expect(checkAddressesOf({ record: `**${heading}** http://127.0.0.1:3000/cart` })).toEqual([]);
  });
});

describe('a long line about the work is shown as its points', () => {
  it('by semicolons and by sentences; a short one stays a line', () => {
    expect(points('Images are lazy; fonts are next')).toEqual(['Images are lazy; fonts are next']);
    expect(points('Stage 3 is done: the letter and the reason stand in the row; tests 669 of 669; commit 6b59312 is pushed. The record waits for a signature.')).toEqual([
      'Stage 3 is done: the letter and the reason stand in the row',
      'tests 669 of 669',
      'commit 6b59312 is pushed',
      'The record waits for a signature',
    ]);
  });

  it('brackets and quotes are not taken apart, and one left open does not glue the rest', () => {
    expect(points('Three sources are read (orders; returns; stock. All of them), and the page says "wait; loading. Please". Next is the export.')).toEqual([
      'Three sources are read (orders; returns; stock. All of them), and the page says "wait; loading. Please"',
      'Next is the export',
    ]);
    expect(points('The page is ready for the review of the whole team (see the list; the tests pass on every machine')).toHaveLength(2);
  });

  it('an address, a file, a date and an initial end nothing', () => {
    const line = 'Look at http://localhost:5173/list?tab=a.b and e2e/words.py as of 16.12.2026 Friday with A. Smith and i. e. Everybody';
    expect(points(line)).toEqual([line]);
  });
});
