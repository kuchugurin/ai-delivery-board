// Accepting several pieces of work with one press, and which work that is right for.
//
// WHY. Agents hand over more than a person can open one by one, and whoever has to press "Accept" thirty times stops reading. So calm work stands together:
// another agent has checked it, the checks themselves are as they were, and what was accepted before still holds. The person reads what the agents have
// decided by themselves and presses once. Everything else is accepted one by one, and one word says why.
//
// WHAT IS NOT KNOWN IS NOT CALM. When nobody can say who checked the work, or the board has not seen its code, the card stands alone.
//
// The press is still the word of a person: an agent cannot accept, neither one card nor thirty.
import { Refusal, findCard, isSensitive, mustHold, moveCard, moveRefusal, openQuestions, pinAll, requireHuman } from './board.ts';
import type { Board, Card, Gate, NotAnother } from './board.ts';
import { t } from '../i18n/index.ts';

/** Why a card is accepted by itself, the weightiest first: one word is said, and it is the first of these. */
export const ALONE = ['question', 'large', 'sensitive', 'checks', 'code', 'earlier', 'before', 'itself', 'nobody', 'unseen'] as const;
export type Alone = (typeof ALONE)[number];

/** Who has checked the work: somebody else than those who did it, they themselves, or nobody can say who. */
export type Checked = 'other' | 'itself' | 'nobody';
/**
 * What the code of the work says. same: the checks are as they were. changed: earlier tests or the rules of the checks were changed. unready: the checks on
 * GitHub have failed or still run, or a reviewer asks for changes. unseen: the board has not seen the code, or not all of it.
 */
export type CodeStands = 'same' | 'changed' | 'unready' | 'unseen';

/** What is asked of a pull request here (PullRef in server/pulls.ts). */
export interface PullLooks {
  readonly state: 'open' | 'draft' | 'merged' | 'closed' | 'unknown';
  readonly checks: 'ok' | 'failed' | 'running' | null;
  readonly review: 'approved' | 'changes' | null;
  /** The checks it changes; `null`: that could not be seen. Of an open one its absence says that it changes none. */
  readonly touched?: { readonly count: number } | null;
}
/** `staged`: the files that are ready to commit for this card, on one's own computer. */
export function codeStands(pulls: readonly PullLooks[], staged?: { readonly touched?: { readonly count: number } }): CodeStands {
  const all = pulls.filter((p) => p.state !== 'closed');
  if ([...all, staged].some((x) => (x?.touched?.count ?? 0) > 0)) return 'changed';
  const live = all.filter((p) => p.state === 'open' || p.state === 'draft');
  if (live.some((p) => p.checks === 'failed' || p.checks === 'running' || p.review === 'changes')) return 'unready';
  // Of a merged one GitHub is not asked for the files any more.
  if (all.some((p) => p.touched === null || !live.includes(p))) return 'unseen';
  return live.length > 0 || staged !== undefined ? 'same' : 'unseen';
}

type Handed = Pick<Card, 'id' | 'section' | 'criteria' | 'requirements'>;
type Pinned = Pick<Board, 'requirements'>;

/** Every mark on the card, those about what was accepted before too. `notAnother`: whether this agent is another one than those who did the work. */
export function checkedOn(board: Pinned, card: Handed, notAnother: (name: string) => NotAnother | null): Checked {
  const marks = [...card.criteria, ...mustHold(board, card).flatMap((x) => x.answer ?? [])].map(({ checked_by: by }) => (by === null ? null : by === undefined || by === '' ? 'nameless' : notAnother(by)));
  return marks.includes('same') ? 'itself' : marks.some((x) => x !== null) ? 'nobody' : 'other';
}

/** Of work that could be accepted as it stands (handedOver in waiting.ts says "ready"). `null`: together with others. */
export function whyAlone(board: Pinned, card: Handed & Pick<Card, 'track' | 'data_class' | 'questions'>, checked: Checked, code: CodeStands): Alone | null {
  const so: Readonly<Record<Alone, boolean>> = {
    question: openQuestions(card).length > 0,
    large: card.track === 'full',
    sensitive: isSensitive(card),
    checks: code === 'changed',
    code: code === 'unready',
    earlier: mustHold(board, card).some((x) => x.state !== 'holds'),
    before: card.criteria.some((c) => c.before_return),
    itself: checked === 'itself',
    nobody: checked === 'nobody',
    unseen: code === 'unseen',
  };
  return ALONE.find((why) => so[why]) ?? null;
}

/** The word at the end of its line. */
export const aloneWord = (why: Alone): string =>
  ({
    question: t('has a question', 'есть вопрос'),
    large: t('large', 'крупная'),
    sensitive: t('sensitive data', 'чувствительные данные'),
    checks: t('changed the checks', 'менял проверки'),
    code: t('code is not ready', 'код не готов'),
    earlier: t('earlier not checked', 'прежнее не проверено'),
    before: t('old check', 'проверка старая'),
    itself: t('checked by itself', 'проверил сам'),
    nobody: t('checked by whom?', 'кто проверил?'),
    unseen: t('code not seen', 'код не виден'),
  })[why];

// ------------------------------------------------------------------------------------------- the press

/** So many cards at once: whoever takes more has not read what the agents decided. */
export const MOST_TOGETHER = 50;

/** A card that was not accepted with the others. `why`: a reason of the list above, `changed`, `code_changed`, `gone`, or the code of the rule that refused it. */
export interface Stayed {
  readonly id: string;
  readonly why: string;
  readonly words: string;
}
export interface Together {
  readonly accepted: readonly string[];
  readonly stayed: readonly Stayed[];
}
/** What whoever keeps the board knows about each of the cards. */
export interface Facts {
  /** It is not what the person has seen. */
  readonly changed?: (id: string) => boolean;
  /** Pull requests of the card whose last code the person has not had in front of them. */
  readonly newCode?: (id: string) => readonly number[];
  /** Left out where only the page knows of the code. */
  readonly code?: (id: string) => CodeStands;
}

function namesIn(ids: unknown): string[] {
  const list = Array.isArray(ids) ? ids : [];
  if (list.length === 0 || list.length > MOST_TOGETHER || !list.every((id): id is string => typeof id === 'string') || new Set(list).size !== list.length) {
    throw new Refusal('invalid_cards', t(`cards is a list of 1 to ${MOST_TOGETHER} different card ids.`, `cards - список от 1 до ${MOST_TOGETHER} разных id карточек.`), 400);
  }
  return list;
}

const gateAt = (gate: Gate, id: string): Gate => gate.at?.(id) ?? gate;

/** Why this card is not accepted with the others; `null`: it is. */
function stays(board: Board, id: string, now: string, gate: Gate, facts: Facts): Omit<Stayed, 'id'> | null {
  const card = board.cards.find((c) => c.id === id);
  if (card?.stage !== 'verify') return { why: 'gone', words: t('It does not wait for you any more.', 'Карточка вас больше не ждёт.') };
  if (facts.changed?.(id)) return { why: 'changed', words: t('The card has changed meanwhile. Look at it and accept it by itself.', 'Карточку тем временем изменили. Посмотрите и примите её отдельно.') };
  const unseen = (facts.newCode?.(id) ?? []).map((n) => `#${n}`).join(', ');
  if (unseen !== '') return { why: 'code_changed', words: t(`There is code you have not seen yet: ${unseen}. Look at it and accept the card by itself.`, `Есть код, которого вы ещё не видели: ${unseen}. Посмотрите и примите карточку отдельно.`) };
  const refusal = moveRefusal(board, card, 'release', gate, now.slice(0, 10));
  if (refusal) return { why: refusal.code, words: refusal.message };
  const mine = gateAt(gate, id);
  const alone = whyAlone(board, card, checkedOn(board, card, (name) => mine.notAnother?.(name) ?? null), facts.code?.(id) ?? 'same');
  return alone === null ? null : { why: alone, words: t(`It is accepted by itself: ${aloneWord(alone)}.`, `Её принимают отдельно: ${aloneWord(alone)}.`) };
}

/**
 * Accept these cards, all with one press. One that has changed since the person saw it, or that is not calm, stays, and the others are accepted all the same.
 * With nothing left to accept it is a refusal.
 */
export function acceptTogether(board: Board, ids: unknown, now: string, gate: Gate, facts: Facts = {}): Together {
  requireHuman(gate, 'Accepting work is up to a person on the board page.', 'Принять работу может только человек на странице доски.');
  const asked = namesIn(ids);
  const stayed = new Map<string, Omit<Stayed, 'id'>>();
  for (const id of asked) {
    const why = stays(board, id, now, gate, facts);
    if (why !== null) stayed.set(id, why);
  }
  for (;;) {
    const accepted = asked.filter((id) => !stayed.has(id));
    const left = asked.flatMap((id) => (stayed.has(id) ? [{ id, ...(stayed.get(id) as Omit<Stayed, 'id'>) }] : []));
    if (accepted.length === 0) throw new Refusal('nothing_accepted', left.map(({ id, words }) => `${id}: ${words}`).join(' '), 409);
    // On a copy: a card may turn out not to fit in the middle of its acceptance, and then none of it has happened.
    const next = structuredClone(board);
    let at = '';
    try {
      const along = accepted.length > 1 ? { together: accepted.length } : {};
      for (at of accepted) moveCard(next, at, 'release', null, now, gateAt(gate, at), { ...along, pinsLater: true });
      // What one of them pins is asked of later work, and not of the work that was accepted by the same press.
      for (at of accepted) pinAll(next, findCard(next, at), now, gateAt(gate, at));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      stayed.set(at, { why: e.code, words: e.message });
      continue;
    }
    Object.assign(board, next);
    return { accepted, stayed: left };
  }
}
