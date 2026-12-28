// What the card window tells whoever decides: how to check the work, who did it and who has checked it, what the agent reported, and whether it knows that
// the work came back.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sinceReturnOf } from '../server/activity';
import type { Trace } from '../server/activity';
import type { HandOver } from '../src/api/client';
import { agentTitle, productOf } from '../src/domain/agents';
import { ackJournal, createCard, emptyBoard, moveCard, updateCard } from '../src/domain/board';
import type { Card, Criterion, Place, StageId, StageMove } from '../src/domain/board';
import { beginningOf, checkAddressesOf, checkPartOf, saysHow, whereOf } from '../src/domain/record';
import type { RecordBlock } from '../src/domain/record';
import type { AgentForecast, CardEconomics, Tokens } from '../src/domain/economics';
import { setLangResolver } from '../src/i18n';
import { costsInShort } from '../src/kanban/costsInShort';
import { backIn } from '../src/domain/waiting';
import { backWords, checkWords, deciderOf, hearsOf, isOutdated, pagesOf, personName, toldOf, unheardOf } from '../src/kanban/story';
import type { Story } from '../src/kanban/story';
import { checkedApart, checkedBy, waitsForAnother, whoDid } from '../src/kanban/whoDid';
import { HUMAN } from './helpers';

beforeEach(() => setLangResolver(() => 'en'));
afterEach(() => setLangResolver(() => 'en'));
/** The same in both languages, one after the other. */
const both = <T>(say: () => T): [T, T] => {
  const en = say();
  setLangResolver(() => 'ru');
  const ru = say();
  setLangResolver(() => 'en');
  return [en, ru];
};

const CLAUDE = 'claude-code 2.1.356';
const CODEX = 'codex-mcp-client 0.60';
const ok = (by?: string | null): Criterion => ({ text: 'Works', done: true, result: '40 of 40', ...(by === undefined ? {} : { checked_by: by }) });
const bad = (by: string | null): Criterion => ({ text: 'Works', done: false, failed: true, result: '38 of 40', checked_by: by });
const open = (more: Partial<Criterion> = {}): Criterion => ({ text: 'Works', done: false, ...more });
const inVerify = (...criteria: Criterion[]) => ({ stage: 'verify' as const, criteria });

describe('the name of an agent', () => {
  it('is the one people know it by, without a version', () => {
    expect(['claude-code 2.1.356', 'Claude Code', 'codex-mcp-client/0.60', 'Codex', 'cursor-vscode 1.0', 'opencode 0.3', 'hermes-agent v2'].map(agentTitle)).toEqual(['Claude Code', 'Claude Code', 'Codex', 'Codex', 'Cursor', 'opencode', 'Hermes']);
  });
  it('stays as it was given when somebody has chosen it, and is still the same program for the rules', () => {
    expect(['claude-reviewer 3', 'codex-reviewer'].map(agentTitle)).toEqual(['claude-reviewer', 'codex-reviewer']);
    expect(agentTitle('')).toBe('');
    expect(agentTitle('constructor')).toBe('constructor');
    expect(productOf('claude-reviewer 3')).toBe(productOf(CLAUDE));
    expect(productOf('house-agent 1.2')).not.toBe(productOf(CLAUDE));
  });
});

describe('who did the work and who checked it', () => {
  const says = (criteria: Criterion[], authors: string[], alone = true) => both(() => whoDid({ criteria }, authors, alone));

  it('names both when they differ', () => {
    expect(says([ok(CODEX), ok(CODEX)], [CLAUDE])).toEqual(['Done by Claude Code, checked by Codex', 'Сделал Claude Code, проверил Codex']);
    expect(says([ok(null)], [CLAUDE])).toEqual(['Done by Claude Code, checked by you', 'Сделал Claude Code, проверили вы']);
    // On a server a mark of a person has no name, and it is not said that it was the reader.
    expect(says([ok(null)], [CLAUDE], false)).toEqual(['Done by Claude Code, checked by a person', 'Сделал Claude Code, проверил человек']);
    expect(says([ok(CODEX), ok(null)], [CLAUDE])).toEqual(['Done by Claude Code, checked by Codex and you', 'Сделал Claude Code, проверили Codex и вы']);
    expect(says([ok(CLAUDE)], [CLAUDE, CODEX])).toEqual(['Done by Claude Code and Codex, checked by Claude Code', 'Сделали Claude Code и Codex, проверил Claude Code']);
  });

  it('says that the agent has checked its own work, also when only a part of it', () => {
    expect(says([ok(CLAUDE), ok('Claude Code')], [CLAUDE])).toEqual(['Done and checked by Claude Code', 'Сделал и проверил Claude Code']);
    expect(says([ok(CLAUDE), bad(CODEX)], [CLAUDE])).toEqual(['Done by Claude Code, checked by Codex and itself', 'Сделал Claude Code, проверили Codex и он сам']);
    expect(says([ok(null), ok(CLAUDE), ok(CODEX)], [CLAUDE])).toEqual(['Done by Claude Code, checked by Codex, itself and you', 'Сделал Claude Code, проверили Codex, он сам и вы']);
  });

  it('a helper of the same program under a name of its own is named, and is still not another agent', () => {
    expect(says([ok('claude-reviewer 2')], [CLAUDE])).toEqual(['Done by Claude Code, checked by claude-reviewer', 'Сделал Claude Code, проверил claude-reviewer']);
    expect(says([ok('claude-reviewer 2'), ok(CLAUDE)], [CLAUDE])[0]).toBe('Done by Claude Code, checked by claude-reviewer and itself');
    expect(checkedApart({ criteria: [ok('claude-reviewer 2'), ok(CLAUDE)] })).toBe(true);
    expect(checkedBy(ok('claude-reviewer 2'), [CLAUDE], true)).toBe('checked by claude-reviewer');
    expect(waitsForAnother(inVerify(ok('claude-reviewer 2')), [CLAUDE])).toBe(true);
  });

  it('two names of one program are both named, and neither is another agent for the other', () => {
    const both_ = [CLAUDE, 'claude-ai'];
    expect(says([ok(CLAUDE)], both_)).toEqual(['Done by Claude Code and claude-ai, checked by Claude Code', 'Сделали Claude Code и claude-ai, проверил Claude Code']);
    expect(waitsForAnother(inVerify(ok(CLAUDE)), both_)).toBe(true);
    expect(waitsForAnother(inVerify(ok(CLAUDE), ok(CODEX)), both_)).toBe(false);
    expect(waitsForAnother(inVerify(ok(CLAUDE)), [CLAUDE, CODEX])).toBe(false);
  });

  it('says only what is known', () => {
    expect(says([ok(CODEX)], [])).toEqual(['Checked by Codex', 'Проверил Codex']);
    expect(says([ok(null)], [])).toEqual(['Checked by you', 'Проверили вы']);
    expect(says([open()], [])).toEqual([null, null]);
    expect(says([open()], [CLAUDE])).toEqual(['Done by Claude Code', 'Сделал Claude Code']);
    // Words under an open criterion are no check, and a mark from before names were kept says nothing about the others.
    expect(says([open({ result: 'Look at the page', checked_by: CLAUDE })], [CLAUDE])).toEqual(['Done by Claude Code', 'Сделал Claude Code']);
    expect(says([ok(CODEX), ok()], [CLAUDE])).toEqual(['Done by Claude Code', 'Сделал Claude Code']);
    // An agent that gave no name may be the same one: nothing is said of itself.
    expect(says([ok('')], [''])).toEqual(['Done by an agent without a name, checked by an agent without a name', 'Сделал агент без имени, проверил агент без имени']);
  });

  it('is said under each criterion only when the marks are of different hands', () => {
    expect(checkedApart({ criteria: [ok(CLAUDE), ok('Claude Code'), open()] })).toBe(false);
    expect(checkedApart({ criteria: [ok(CLAUDE), bad(CODEX)] })).toBe(true);
    expect(checkedApart({ criteria: [ok(CLAUDE), ok(null)] })).toBe(true);
    const under = (c: Criterion, alone = true) => both(() => checkedBy(c, [CLAUDE], alone));
    expect(under(ok(CLAUDE))).toEqual(['checked by the agent that did the work', 'проверил сам исполнитель']);
    expect(under(bad(CODEX))).toEqual(['checked by Codex', 'проверил Codex']);
    expect(under(ok(null))).toEqual(['checked by you', 'проверили вы']);
    expect(under(ok(null), false)).toEqual(['checked by a person', 'проверил человек']);
    expect(under(open({ result: 'Look at the page', checked_by: CODEX }))).toEqual(['written by Codex', 'записал Codex']);
    expect(under(open({ result: 'Later', checked_by: null }))).toEqual(['written by you', 'записали вы']);
    expect(under(open())).toEqual([null, null]);
    // Two did the work: "the agent that did it" would be either of them.
    expect([ok(CLAUDE), ok(CODEX)].map((c) => checkedBy(c, [CLAUDE, CODEX], true))).toEqual(['checked by Claude Code', 'checked by Codex']);
  });

  it('another agent is asked for when one has to check, or when nobody but the author did', () => {
    expect(waitsForAnother(inVerify(ok(CLAUDE)), [CLAUDE])).toBe(true);
    expect(waitsForAnother(inVerify(ok(CLAUDE), open({ check_by: 'other_agent' })), [CLAUDE])).toBe(true);
    expect(waitsForAnother(inVerify(ok(CLAUDE), ok(CODEX)), [CLAUDE])).toBe(false);
    expect(waitsForAnother(inVerify(ok(CLAUDE), ok(null)), [CLAUDE])).toBe(false);
    expect(waitsForAnother(inVerify({ ...ok(CODEX), check_by: 'other_agent' }), [CLAUDE])).toBe(false);
    // Its word was about the work as it was before the return.
    expect(waitsForAnother(inVerify({ ...ok(CODEX), check_by: 'other_agent', before_return: true }), [CLAUDE])).toBe(true);
    expect(waitsForAnother(inVerify(open()), [CLAUDE])).toBe(false);
    expect(waitsForAnother({ stage: 'build', criteria: [ok(CLAUDE)] }, [CLAUDE])).toBe(false);
    expect(both(() => checkWords('shop', 'K-005'))).toEqual([
      'Check card K-005 on the board, project "shop": go through its criteria and write down what you got.',
      'Проверь карточку K-005 на доске, проект "shop": пройди по критериям и запиши, что получилось.',
    ]);
  });
});

describe('how to check, out of the description', () => {
  const RECORD = `Why it was wanted.

**How to check** · http://127.0.0.1:3000/cart
1. Put an item in the cart
   → the total is $58
2. Pay
Tried on a phone as well.

**What is done**
- the cart

\`\`\`commit
A cart
\`\`\``;
  const kinds = (blocks: readonly RecordBlock[]) => blocks.map((b) => b.kind);

  it('goes to the top, up to the next heading, and nothing is lost', () => {
    const { how, rest } = checkPartOf(RECORD);
    expect(kinds(how)).toEqual(['heading', 'steps', 'paragraph']);
    expect(kinds(rest)).toEqual(['paragraph', 'heading', 'list', 'code']);
    expect(checkPartOf(null)).toEqual({ how: [], rest: [] });
    expect(checkPartOf('Only a story.').how).toEqual([]);
  });
  it('a heading of another kind is a heading too, and what is not found is not called unwritten', () => {
    for (const head of ['## How to check · http://127.0.0.1:3000/cart', '### **How to check** · http://127.0.0.1:3000/cart ###', '**How To Check** · http://127.0.0.1:3000/cart']) {
      const { how, rest } = checkPartOf(`# Cart\n${head}\n1. Pay\n## What is done\nThe cart.`);
      expect([how[0], kinds(how), kinds(rest)]).toMatchObject([{ where: 'http://127.0.0.1:3000/cart' }, ['heading', 'steps'], ['heading', 'heading', 'paragraph']]);
      expect(saysHow({ how, rest })).toBe(true);
    }
    expect(kinds(checkPartOf('#12 is fixed\n#not a heading').rest)).toEqual(['paragraph']);
    // The steps begin with words of their own, so they went to the rest: whoever looks for them is sent there.
    const says = (text: string | null) => saysHow(checkPartOf(text));
    for (const more of ['', ', sign in as anna', '\n\nThe shop has to run.']) expect(says(`**How to check** · http://127.0.0.1:3000/cart${more}\n\n**Sign in first.** As anna.\n1. Pay`)).toBe(false);
    expect([says(null), says('**How to check** · http://127.0.0.1:3000/cart'), says('**How to check** · run npm test'), says('**How to check**\nRun npm test.\n\n**What is done**\n- the cart')]).toEqual([false, false, true, true]);
    // Numbered lines somewhere else are its own story when the section has steps of its own.
    expect(says('**How to check**\n1. Pay\n\n**What is done**\n1. The cart\n2. The email')).toBe(true);
  });
  it('a smaller heading belongs to the section it stands in, and an equal one ends it', () => {
    const { how, rest } = checkPartOf('## How to check\n### On a computer\n1. Pay\n**On a phone:** the same.\n## What is done\n### The cart\nIt keeps the items.');
    expect([kinds(how), kinds(rest)]).toEqual([['heading', 'heading', 'steps', 'heading', 'paragraph'], ['heading', 'heading', 'paragraph']]);
    // Steps under a line with a colon go on with the steps above it, unless every section here is written with a colon.
    const phone = '1. Pay\n\n**On a phone:**\n1. Pay\n\n**What is done.** The cart.';
    for (const head of ['**How to check** · http://127.0.0.1:3000/cart', '**How to check.**', '**How to check**', '## How to check']) expect([head, kinds(checkPartOf(`${head}\n${phone}`).how)]).toEqual([head, ['heading', 'steps', 'heading', 'steps']]);
    for (const head of ['**How to check:**', '**How to check**:']) expect([head, kinds(checkPartOf(`${head}\n${phone}`).how)]).toEqual([head, ['heading', 'steps']]);
    // Words with a colon are a section as often as not, and they stay where they were.
    expect(kinds(checkPartOf('**How to check** · http://127.0.0.1:3000/cart\n1. Pay\n\n**What is done:** the cart.').rest)).toEqual(['heading', 'paragraph']);
    // One screen after another, each with its own section.
    expect(kinds(checkPartOf('**How to check** · http://127.0.0.1:3000/a\n1. Pay\n**How to check the email**\n1. Open it\n**What is done**\nAll.').how)).toEqual(['heading', 'steps', 'heading', 'steps']);
  });
  it('a section in bold is one after a "#" as well, unless the steps are divided so themselves', () => {
    const done = checkPartOf('## How to check\n1. Pay\n\n**What is done.** The cart.\n\n**What is not done.** The email.\n\n**How to check** · http://127.0.0.1:3000/mail\n1. Open it');
    expect([kinds(done.how), kinds(done.rest)]).toEqual([['heading', 'steps', 'heading', 'steps'], ['heading', 'paragraph', 'heading', 'paragraph']]);
    expect(kinds(checkPartOf('## How to check\n**On a computer.** Pay.\n\n**On a phone.** The same.\n## What is done\n**The cart.** All of it.').how)).toEqual(['heading', 'heading', 'paragraph', 'heading', 'paragraph']);
    expect(kinds(checkPartOf('## How to check\n1. Pay\n\n**Tried** · on staging\n\nAll of it.').rest)).toEqual(['heading', 'paragraph']);
    // The next section begins anew.
    expect(kinds(checkPartOf('## How to check\n**On a computer.** Pay.\n## How to check the email\n1. Open it\n\n**What is done.** All.').how)).toEqual(['heading', 'heading', 'paragraph', 'heading', 'steps']);
  });
  it('a comment of a command under a step is no heading, and the steps after it are not lost', () => {
    const { how, rest } = checkPartOf('## How to check\n1. Start the shop:\n   # in its folder\n   npm start\n2. Pay\n3. Look at the email');
    expect([kinds(how), rest]).toEqual([['heading', 'steps'], []]);
    expect(how[1]).toMatchObject({ items: [{ act: 'Start the shop: # in its folder npm start' }, { act: 'Pay' }, { act: 'Look at the email' }] });
  });
  it('what stands in the heading besides its name is kept, and an address in it is a page to open', () => {
    const said = (heading: string) => {
      const [head] = checkPartOf(`${heading}\n1. Pay`).how;
      return head?.kind === 'heading' ? [whereOf(head), checkAddressesOf({ record: heading })] : null;
    };
    const cart = 'http://127.0.0.1:3000/cart';
    expect(said(`## How to check: ${cart}`)).toEqual([cart, [cart]]);
    expect(said('## Как проверить (на стенде, войти как anna)')).toEqual(['на стенде, войти как anna', []]);
    expect(said(`**How to check on a phone** · ${cart}`)).toEqual([`on a phone · ${cart}`, [cart]]);
    expect(said(`**How to check** · ${cart} · as anna`)).toEqual([`${cart} · as anna`, [cart]]);
    expect(said(`## How to check \u2014 ${cart}`)).toEqual([cart, [cart]]);
    // As a link of Markdown, by its address or by words.
    expect(said(`## How to check · [${cart}](${cart})`)).toEqual([`[${cart}](${cart})`, [cart]]);
    expect(said(`**How to check** · [the cart](${cart}), then [the email](${cart}/mail).`)?.[1]).toEqual([cart, `${cart}/mail`]);
    expect(said('## How to check')).toEqual(['', []]);
    for (const other of ['## How to checkout', '## How to check out the branch']) expect(checkPartOf(`${other}\n1. Pay`).how).toEqual([]);
  });
  it('an arrow under a step says what is seen after it, with an indent and without', () => {
    const step = { act: 'Pay', see: ['the order opens', 'an email comes'] };
    for (const text of ['1. Pay\n   → the order opens\n   → an email comes', '1. Pay\n→ the order opens\n→ an email comes']) expect(checkPartOf(`**How to check**\n${text}\n2. Close it`).how[1]).toEqual({ kind: 'steps', start: 1, items: [step, { act: 'Close it', see: [] }] });
    // Under anything else such a line is what it was: text.
    expect(kinds(checkPartOf('**How to check**\n- Pay\n→ the order opens').how)).toEqual(['heading', 'list', 'paragraph']);
    expect(kinds(checkPartOf('**How to check**\nPay\n→ the order opens').how)).toEqual(['heading', 'paragraph']);
  });
  it('the message of the commit is not a step, and an example in the steps is', () => {
    const last = checkPartOf('**Как проверить**\n1. Запустить\n```\nnpm test\n```\n\n```commit\nКорзина\n```');
    expect([kinds(last.how), kinds(last.rest)]).toEqual([['heading', 'steps', 'code'], ['code']]);
  });

  const steps = (n: number, see = 1): RecordBlock => ({ kind: 'steps', start: 1, items: Array.from({ length: n }, (_, i) => ({ act: `Step ${i + 1}`, see: Array<string>(see).fill('seen') })) });
  it('a long one begins with its first steps, and the rest is counted', () => {
    expect(beginningOf([steps(5)], 9)).toEqual({ shown: [steps(5)], left: 0 }); // ten lines: the button would take as much
    expect(beginningOf([steps(8)], 9)).toEqual({ shown: [steps(4)], left: 4 });
    expect(beginningOf([steps(8), { kind: 'paragraph', text: 'On two browsers.' }], 9).left).toBe(5);
    expect(beginningOf([], 9)).toEqual({ shown: [], left: 0 });
  });
  it('never begins with nothing, nor ends with a heading that has nothing under it', () => {
    const long = { kind: 'paragraph', text: 'x'.repeat(75 * 30) } as const;
    expect(beginningOf([long, steps(3)], 9)).toEqual({ shown: [long], left: 3 });
    expect(beginningOf([steps(4), { kind: 'heading', text: 'By hand' }, steps(9)], 9)).toMatchObject({ shown: [steps(4)], left: 9 });
  });
});

describe('the cost in a word or two', () => {
  const tokens = (n: number): Tokens => ({ input: n, output: 0, cache_read: 0, cache_write_5m: 0, cache_write_1h: 0 });
  const data = (spent: number, usd: number, more: Partial<CardEconomics> = {}): CardEconomics =>
    ({ id: 'K-001', title: 'Cart', section: '', track: 'small', accepted_at: null, place: 'verify', actual: { tokens: tokens(spent), api_usd: usd, paid_usd: 0, unpriced: false, lines: [] }, redone: [], estimate_tokens: null, forecast: [], saved: null, ...more }) as unknown as CardEconomics;
  const forecast = (more: Partial<AgentForecast>): AgentForecast => ({ agent: 'a', tokens: tokens(2_000_000), basis: 'track', history: 5, api_usd: 5, low_usd: 4, high_usd: 8, paid_usd: 0, ...more });
  const saved = (usd: { low: number | null; about: number; high: number | null } | null, basis: 'track' | 'manual' = 'track', span: [number | null, number | null] = [1_000_000, 3_000_000]) =>
    ({ at: '2026-12-20T10:00:00+05:00', basis, track: 'small', cards: 5, tokens: { low: span[0], about: 2_000_000, high: span[1] }, usd }) as CardEconomics['saved'];
  const says = (x: CardEconomics) => { const { spent, expected } = costsInShort(x); return [spent, expected && `${expected.name} ${expected.value}`]; };

  it('says what the card has cost and what was usual when its work began', () => {
    expect(says(data(1_500_000, 4.1, { saved: saved({ low: 3, about: 4, high: 6 }), forecast: [forecast({})] }))).toEqual(['$4.10', 'Usually $3-6']);
    // Without a kept forecast: from the cheapest agent to the dearest.
    expect(says(data(0, 0, { forecast: [forecast({}), forecast({ agent: 'b', low_usd: 9, high_usd: 14 })] }))).toEqual([null, 'Usually $4-14']);
    expect(says(data(0, 0))).toEqual([null, null]);
  });
  it('an estimate is a forecast and not what is usual, and one changed since counts', () => {
    expect(says(data(1, 1, { saved: saved({ low: null, about: 5, high: null }, 'manual', [null, null]) }))[1]).toBe('Forecast about $5');
    const manual = forecast({ basis: 'manual', history: 0, api_usd: 7, low_usd: null, high_usd: null });
    expect(says(data(1, 1, { estimate_tokens: 9_000_000, saved: saved({ low: 3, about: 4, high: 6 }), forecast: [manual] }))[1]).toBe('Forecast about $7');
  });
  it('says it in tokens where there is no price', () => {
    const unpriced = data(1_500_000, 0, { saved: saved(null) });
    expect(says({ ...unpriced, actual: { ...unpriced.actual, unpriced: true } })).toEqual(['1.5M tokens', 'Usually 1M - 3M tokens']);
  });
});

const NOW = '2026-12-27T12:00:00+05:00';
const THEN = '2026-12-27T13:00:00+05:00';
const said = (at: string, more: Partial<HandOver> = {}): HandOver => ({
  card: 'K-001', at, agent: CLAUDE, model: 'claude-opus-5-6', title: 'Cart', track: 'small', data_class: 'internal', solution: null, review: null, risks: null, own_decisions: [], criteria: [], outcome: null, outcome_at: null, outcome_note: null, ...more,
});

describe('the reports of a card', () => {
  const history = (...moves: [at: string, own?: string[]][]): Pick<Card, 'history'> => ({ history: moves.map(([at, own]) => ({ at, from: 'build', to: 'verify', ...(own ? { own_decisions: own } : {}) })) });

  it('are its hand-overs, the newest first; "nothing" is told from "not asked"', () => {
    const told = toldOf(history([NOW, ['A year']], [THEN, []]), [said(THEN, { solution: 'Once more' }), said(NOW, { own_decisions: ['A year'] })]);
    expect(told.map((x) => [x.at, x.own, x.said?.solution])).toEqual([[THEN, [], 'Once more'], [NOW, ['A year'], null]]);
    expect(toldOf(history([NOW]), [said(NOW)])[0]?.own).toBeNull();
  });
  it('one from before the database is there once, also after it got its line there later', () => {
    const old = history([NOW, ['A year']]);
    expect(toldOf(old, [])).toEqual([{ at: NOW, own: ['A year'], said: null }]);
    expect(toldOf(old, [said(THEN, { own_decisions: ['A year'], outcome: 'returned', outcome_at: THEN })])).toHaveLength(1);
    expect(toldOf(old, [said(THEN, { own_decisions: ['Two years'] })])).toHaveLength(2);
    // Two that said "nothing" are not one and the same because of it.
    expect(toldOf(history([NOW, []]), [said(THEN)])).toHaveLength(2);
  });
  it('the time is the same in another zone', () => {
    expect(toldOf(history([NOW, []]), [said('2026-12-27T07:00:00Z')])).toHaveLength(1);
  });
});

describe('who decided', () => {
  const by = (person: string | null, yours: boolean, agent: string | null = null) => [said(NOW, { outcome: 'returned', outcome_at: THEN, decided_by: { person, yours, agent } })];

  it('is named where several people work, and nothing is said where there is one', () => {
    expect(both(() => deciderOf(by('Anna', false), THEN))).toEqual(['Anna', 'Anna']);
    expect(both(() => deciderOf(by('Anna', true), THEN))).toEqual(['You', 'Вы']);
    expect(both(() => deciderOf(by(null, false), THEN))).toEqual(['A person', 'Человек']);
    expect(deciderOf(by('Anna', true, CODEX), THEN)).toBe('Codex');
    expect(deciderOf([said(NOW, { outcome: 'returned', outcome_at: THEN })], THEN)).toBeNull();
    expect(deciderOf(by('Anna', false), NOW)).toBeNull();
  });
  it('a line of the log is "you" where there is one person, and elsewhere only your own', () => {
    expect([{}, { person: 'Anna', yours: true }, { person: 'Anna', yours: false }, { person: null, yours: false }].map(personName)).toEqual(['You', 'You', 'Anna', 'A person']);
  });
});

describe('work that came back', () => {
  const LATER = '2026-12-27T14:00:00+05:00';
  /** Handed over by an agent, sent back by the human an hour later. */
  function world(reason = 'the total is wrong', to: StageId = 'build') {
    const board = emptyBoard();
    const { id } = createCard(board, { title: 'Cart', criteria: [{ text: 'it loads', done: true }] }, NOW, HUMAN);
    moveCard(board, id, 'verify', null, NOW, HUMAN);
    moveCard(board, id, to, null, THEN, { ...HUMAN, reason });
    const card = () => board.cards.find((c) => c.id === id) as Card;
    return { board, card, id };
  }
  const line = (more: Partial<Trace>): Trace => ({ at: LATER, actor: 'agent', agent: { name: CLAUDE }, action: 'update', from: 'build', to: 'build', fields: ['state'], refused: null, ...more });
  const handed = line({ at: NOW, from: 'build', to: 'verify' });
  const sent = line({ at: THEN, actor: 'human', agent: null, from: 'verify', to: 'build', fields: [] });
  const byHand = { actor: 'human', agent: null } as const;
  /** What the server tells of a card with such lines in its log, the oldest first. */
  const told = (...log: Trace[]): Story => ({ list: [], authors: [], since: sinceReturnOf(log), of: LATER, error: null });

  it('nobody but the human knows it until an agent takes the card, writes to it or reads the journal', () => {
    const { board, card, id } = world();
    const back = card().history.at(-1);
    const unheard = (story: Story | null, held = false) => unheardOf(board, card(), held, story);
    // Nothing has been written since: the card says so by itself, before the log is read and when it is lost.
    expect([unheard(null), unheard(told()), unheard(told(handed, sent))]).toEqual([back, back, back]);
    expect(unheard(told(handed, sent), true)).toBeNull();
    // What is done by the human or refused is no sign that the agent knows. What it wrote before is not one either.
    updateCard(board, id, { section: 'Cart' }, LATER, HUMAN);
    expect(unheard(told(handed, sent, line({ ...byHand, fields: ['section'] }), line({ refused: 'card_taken' })))).toEqual(back);
    expect(unheard(told(handed, sent, line({})))).toBeNull();
    expect(unheard(told(handed, sent, line({ from: null, to: null, fields: [] })))).toBeNull(); // it took the card
    // The card was changed, and nobody can say by whom: nothing is said.
    expect([unheard(null), unheard(told(handed))]).toEqual([null, null]);
    ackJournal(board, board.journal.map((j) => j.id));
    expect(unheard(told(handed, sent))).toBeNull();
  });

  it('a log that has only an earlier return says nothing of the last one, and one that is a moment late does', () => {
    const { board, card, id } = world();
    updateCard(board, id, { state: 'Fixed' }, THEN, HUMAN);
    moveCard(board, id, 'verify', null, LATER, HUMAN);
    const AGAIN = '2026-12-27T15:00:00+05:00';
    moveCard(board, id, 'build', null, AGAIN, { ...HUMAN, reason: 'still wrong' });
    const back = card().history.at(-1);
    const before = told(handed, sent, line({}), line({ from: 'build', to: 'verify' }));
    expect(before.since).toEqual({ at: THEN, until: LATER, heard: true, fields: ['state'] });
    // Sent back on another computer, or a moment ago, before the log was read anew: the card itself says that nothing was written since.
    expect([unheardOf(board, card(), false, before), isOutdated(card(), 'state', before)]).toEqual([back, true]);
    const late = (more: Trace[]) => told(handed, sent, line({}), line({ from: 'build', to: 'verify' }), { ...sent, at: '2026-12-27T15:00:01+05:00' }, ...more);
    expect([unheardOf(board, card(), false, late([])), isOutdated(card(), 'state', late([]))]).toEqual([back, true]);
    expect([unheardOf(board, card(), false, late([line({ at: AGAIN })])), isOutdated(card(), 'state', late([line({ at: AGAIN })]))]).toEqual([null, false]);
    // The time is the same moment in another zone.
    expect(unheardOf(board, card(), false, told({ ...sent, at: '2026-12-27T10:00:00Z' }, line({ at: AGAIN })))).toBeNull();
  });

  it('an answer from another computer is on the card and not in this log, and then it is not said that the agent does not know', () => {
    const { board, card, id } = world();
    const here = told(handed, sent);
    const says = (story: Story) => [unheardOf(board, card(), false, story)?.to, isOutdated(card(), 'state', story), isOutdated(card(), 'next', story)];
    expect(says(here)).toEqual(['build', true, true]);
    // git has brought the card as the agent left it there.
    updateCard(board, id, { state: 'Fixed' }, LATER, HUMAN);
    expect(says(here)).toEqual([undefined, false, false]);
    // The log is still that of the card before this change: what it said holds until it is read anew, or the block would blink at every edit.
    expect(says({ ...here, of: THEN })).toEqual(['build', true, true]);
  });

  it('until an agent writes, a page named in "Next" is that of the last hand-over, and the card on the board does not offer it', () => {
    const { board, card, id } = world();
    updateCard(board, id, { next: 'Look at http://127.0.0.1:3000/cart', record: '**How to check** · http://127.0.0.1:3000/pay\n1. Pay' }, NOW, HUMAN);
    Object.assign(card(), { updated_at: THEN });
    expect(pagesOf(card())).toEqual(['http://127.0.0.1:3000/pay']);
    updateCard(board, id, { state: 'Looking for it' }, LATER, HUMAN);
    expect(pagesOf(card())).toEqual(['http://127.0.0.1:3000/pay', 'http://127.0.0.1:3000/cart']);
  });

  it('it is work again only until it is handed over, wherever the card is moved meanwhile', () => {
    const { board, card, id } = world();
    expect(backIn(card())?.reason).toBe('the total is wrong');
    moveCard(board, id, 'plan', null, LATER, HUMAN);
    expect(backIn(card())).toMatchObject({ to: 'build', reason: 'the total is wrong' });
    expect(unheardOf(board, card(), false, told(handed, sent, line({ ...byHand, to: 'plan', fields: [] })))).toMatchObject({ to: 'build' });
    moveCard(board, id, 'verify', null, LATER, HUMAN);
    expect([backIn(card()), unheardOf(board, card(), false, told(handed, sent))]).toEqual([null, null]);
    expect(backIn({ history: [] })).toBeNull();
    // Accepted, taken back, and only then sent back.
    const at = (from: Place, to: Place): StageMove => ({ at: NOW, from, to });
    expect(backIn({ history: [at('verify', 'build'), at('build', 'verify'), at('verify', 'release')] })).toBeNull();
    expect(backIn({ history: [at('verify', 'build'), at('build', 'release')] })).toBeNull(); // on an old board
    expect(backIn({ history: [at('verify', 'release'), at('release', 'build'), at('build', 'trash'), at('trash', 'build')] })).toMatchObject({ from: 'release' });
  });

  it('the words for the chat have the number, the project and the reason as it was given', () => {
    const card = (stage: StageId) => ({ id: 'K-038', stage });
    expect(both(() => backWords('shop', card('build'), 'the total is wrong'))).toEqual([
      'Card K-038 is back in work, project "shop". What to redo: the total is wrong. Read the card and go on.',
      'Карточка K-038 вернулась в работу, проект "shop". Что переделать: the total is wrong. Прочитай карточку и продолжай.',
    ]);
    expect(backWords('shop', card('plan'), 'why twice?')).toContain('What to redo: why twice? Read');
    expect(backWords('shop', card('build'), undefined)).toBe('Card K-038 is back in work, project "shop". Read the card and go on.');
    // Put off: the agent is not told to go on.
    expect(both(() => backWords('shop', card('inbox'), 'first the other one'))).toEqual([
      'Card K-038 is back in Inbox, project "shop". Why: first the other one. Read the card.',
      'Карточка K-038 вернулась в Inbox, проект "shop". Почему: first the other one. Прочитай карточку.',
    ]);
  });

  it('it is said who has to tell the agent: on a server it may be somebody else\'s', () => {
    const story = (more: Partial<HandOver>, authors: string[] = [CLAUDE]): Story => ({ list: [said(NOW, more)], authors, since: null, of: NOW, error: null });
    // On your own computer it is always you, before the answer is here as well.
    expect([story({}), story({ agent: null }), null].map((x) => hearsOf(x, true))).toEqual(['Claude Code will know it when you say so in the chat.', 'Claude Code will know it when you say so in the chat.', 'The agent will know it when you say so in the chat.']);
    expect(both(() => hearsOf(story({}), true))).toEqual(['Claude Code will know it when you say so in the chat.', 'Claude Code узнает об этом, когда вы напишете ему в чат.']);
    expect(hearsOf(story({ handed_by: { person: 'Anna', yours: true } }), false)).toBe('Claude Code will know it when you say so in the chat.');
    expect(both(() => hearsOf(story({ handed_by: { person: 'Anna', yours: false } }), false))).toEqual(['Claude Code will know it when Anna says so in the chat.', 'Claude Code узнает об этом, когда Anna напишет ему в чат.']);
    expect(hearsOf(story({ handed_by: { person: null, yours: false } }), false)).toBe('Claude Code will know it when it is told in the chat.');
    // Moved to Verify by hand: whoever did that is not the person of the agent. Nobody is named either while the answer is on its way, or when it does not come.
    const neutral = 'will know it when it is told in the chat.';
    for (const yours of [true, false]) expect(hearsOf(story({ agent: null, handed_by: { person: 'Anna', yours } }), false)).toBe(`Claude Code ${neutral}`);
    expect([null, { list: [], authors: [], since: null, of: NOW, error: 'no answer' }, story({ agent: null }, [CLAUDE, CODEX])].map((x) => hearsOf(x, false))).toEqual(Array(3).fill(`The agent ${neutral}`));
    // An agent that gave no name is somebody's too.
    expect(hearsOf(story({ agent: '', handed_by: { person: 'Anna', yours: false } }, ['']), false)).toBe('The agent will know it when Anna says so in the chat.');
  });

  it('"State" and "Next" from before it are not shown until somebody writes new ones', () => {
    const { board, card, id } = world();
    const old = (story: Story | null, field: 'state' | 'next' = 'state') => isOutdated(card(), field, story);
    expect([old(null), old(told()), old(told(handed, sent)), old(told(handed, sent, line({ refused: 'stale_card' })))]).toEqual([true, true, true, true]);
    // Written by the human in the same save that sent the card back: that is the newest there is.
    expect(old(told(handed, { ...sent, fields: ['state', 'stage'] }))).toBe(false);
    updateCard(board, id, { state: 'Looking for it' }, LATER, HUMAN);
    expect(old(told(handed, sent, line({})))).toBe(false);
    expect(old(told(handed, sent, line({})), 'next')).toBe(true);
    // It went on to another stage, and nobody has written anything.
    moveCard(board, id, 'plan', null, LATER, HUMAN);
    expect(old(told(handed, sent, line({ to: 'plan', fields: [] })))).toBe(true);
    // Until the log is read nothing old is shown. When it does not have the return, nobody can say, and the words stay.
    expect([old(null), old(told(handed))]).toEqual([true, false]);
    expect(isOutdated({ updated_at: NOW, history: [] }, 'state', null)).toBe(false);
  });
});
