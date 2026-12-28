// What was accepted once and has to go on holding. A human pins a criterion of accepted work, and from then on whoever works in the same section says
// whether it still holds (mustHold in board.ts). Here is the rest: where each requirement stands now, and the two things only a human does with it.
//
// WHERE IT STANDS IS FOUND, NOT KEPT. The last proof is that of the last accepted card that says it holds, so when that work is taken back, the one before it
// is the last again. A card says what it said on the day it was accepted, in the words of that day: nothing here changes a former acceptance.
import { t } from '../i18n/index.ts';
import { AGENT_GATE, LIMITS, Refusal, acceptedAt, cleanReason, isAccepted, line, pinnedAs, requireHuman, requirementsIn } from './board.ts';
import type { Board, Gate, Proof, Requirement, RequirementAnswer } from './board.ts';

/** Whether anything has ever been pinned in this project: without it neither the page nor an agent hears of requirements. */
export const hasRequirements = (board: Pick<Board, 'requirements'>): boolean => (board.requirements?.list.length ?? 0) > 0;

export interface Shown {
  /** The card whose acceptance showed it. */
  readonly card: string;
  readonly at: string;
  readonly proof: Proof;
}

export interface Standing {
  readonly requirement: Requirement;
  /**
   * `changed`: nobody has checked it since a human changed its words. `missed`: the last accepted work there did not check it. `reopened`: the work it was
   * accepted with is taken back, and no other has shown it.
   */
  readonly state: 'holds' | 'changed' | 'missed' | 'reopened';
  /** Where it held the last time. Of a changed one: in its former words. */
  readonly shown: Shown;
  /** The card that did not check it. */
  readonly missed: string | null;
}

interface Said {
  readonly card: string;
  readonly at: string;
  readonly answer: RequirementAnswer;
}
/** What accepted cards say of each requirement, the oldest first: in their answers, and in their own criteria where one of them has the same words. */
function saidOf(board: Pick<Board, 'cards' | 'archive' | 'requirements'>): ReadonlyMap<string, readonly Said[]> {
  const all = new Map<string, Said[]>();
  for (const card of [...board.cards.filter((c) => isAccepted(c.stage)), ...board.archive]) {
    const at = acceptedAt(card) ?? card.updated_at;
    const add = (answer: RequirementAnswer) => all.set(answer.id, [...(all.get(answer.id) ?? []), { card: card.id, at, answer }]);
    for (const answer of card.requirements ?? []) add(answer);
    if (!hasRequirements(board)) continue;
    for (const { text, done, result, test, checked_by, before_return } of card.criteria) {
      const r = done ? pinnedAs(board, card, { text }) : undefined;
      // The acceptance it was pinned with has its own proof (Requirement.proof), and that one knows more.
      if (r === undefined || (r.card === card.id && Date.parse(at) <= Date.parse(r.at))) continue;
      add({ id: r.id, text, state: 'holds', ...(result === undefined ? {} : { result }), ...(test === undefined ? {} : { test }), ...(checked_by === undefined ? {} : { checked_by }), ...(before_return ? { before_return } : {}) });
    }
  }
  for (const list of all.values()) list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return all;
}

/** `back`: the card it was accepted with is in work again. */
function standingOf(r: Requirement, said: readonly Said[], back: boolean): Standing {
  const pinned: Shown = { card: r.card, at: r.at, proof: r.proof };
  const fresh = (x: Said) => x.answer.before_return !== true; // an old answer was about other work
  const held = said.filter((x) => x.answer.state === 'holds' && fresh(x));
  const now = held.filter((x) => x.answer.text === r.text).at(-1);
  const last = now ?? held.at(-1);
  const shown = last === undefined ? pinned : { card: last.card, at: last.at, proof: last.answer };
  if (r.changes !== undefined && now === undefined) return { requirement: r, state: 'changed', shown, missed: null };
  if (back && now === undefined) return { requirement: r, state: 'reopened', shown, missed: null };
  const missed = said.filter((x) => (x.answer.state === 'unchecked' || !fresh(x)) && x.answer.text === r.text && Date.parse(x.at) > Date.parse(shown.at)).at(-1)?.card ?? null;
  return { requirement: r, state: missed === null ? 'holds' : 'missed', shown, missed };
}

/** Taken back, wherever it lies now. Of a card that is gone nobody can say that. */
const isBack = (board: Pick<Board, 'cards' | 'archive' | 'trash'>, r: Requirement): boolean => [...board.cards, ...board.archive, ...board.trash].some((c) => c.id === r.card && !isAccepted(c.stage));

/** Every requirement that holds now, by the sections of the board, in the order they were pinned. */
export function standingsOf(board: Pick<Board, 'cards' | 'archive' | 'trash' | 'requirements'>): { readonly section: string; readonly list: readonly Standing[] }[] {
  const said = saidOf(board);
  const active = (board.requirements?.list ?? []).filter((r) => r.dropped === undefined);
  return [...new Set(active.map((r) => r.section))].map((section) => ({ section, list: requirementsIn(board, section).map((r) => standingOf(r, said.get(r.id) ?? [], isBack(board, r))) }));
}
/** The same of one requirement. */
export const standingIn = (board: Pick<Board, 'cards' | 'archive' | 'trash' | 'requirements'>, r: Requirement): Standing => standingOf(r, saidOf(board).get(r.id) ?? [], isBack(board, r));

/** What humans have done with the requirements, the newest first. `now`: the words after it; `null`: it was dropped. */
export interface Turned {
  readonly id: string;
  readonly at: string;
  readonly reason: string;
  readonly was: string;
  readonly now: string | null;
  readonly card?: string;
  readonly by?: string;
}
export function turnsOf(board: Pick<Board, 'requirements'>): Turned[] {
  const all = (board.requirements?.list ?? []).flatMap((r): Turned[] => [
    ...(r.changes ?? []).map((c, i, list): Turned => ({ id: r.id, now: list[i + 1]?.was ?? r.text, ...c })),
    ...(r.dropped === undefined ? [] : [{ id: r.id, was: r.text, now: null, ...r.dropped }]),
  ]);
  return all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** What has let a broken requirement through: the turn that took these words away, from whichever card a human has done it. */
export const setAsideBy = (board: Pick<Board, 'requirements'>, answer: Pick<RequirementAnswer, 'id' | 'text'>): Turned | undefined => turnsOf(board).find((x) => x.id === answer.id && x.was === answer.text);

// ---------------------------------------------------------------------------------------------- the command

export const REQUIREMENT_ACTS = ['change', 'drop'] as const;
export type RequirementAct = (typeof REQUIREMENT_ACTS)[number];

/** `was`: the words the human had before their eyes. `card`: the one that has brought it up. */
export type RequirementTurn =
  | { readonly do: 'change'; readonly was?: string; readonly text: string; readonly reason: string; readonly card?: string }
  | { readonly do: 'drop'; readonly was?: string; readonly reason: string; readonly card?: string };

const KNOWN = ['do', 'was', 'text', 'reason', 'card'];

/** The business wants something else now: a human changes the words of a requirement or drops it, and says why. The former words stay in the list. */
export function turnRequirement(board: Board, id: string, sent: unknown, now: string, gate: Gate = AGENT_GATE): Requirement {
  requireHuman(
    gate,
    'What was accepted is changed or dropped by a person, with a reason. If the task itself asks for something else, say so with ask_human.',
    'То, что принято, меняет или снимает человек, с причиной. Если сама задача просит другого, скажите об этом через ask_human.',
  );
  const a = typeof sent === 'object' && sent !== null && !Array.isArray(sent) ? (sent as Readonly<Record<string, unknown>>) : {};
  const unknown = Object.keys(a).filter((k) => a[k] !== undefined && !KNOWN.includes(k));
  if (unknown.length > 0) throw new Refusal('unknown_field', t(`Unknown fields: ${unknown.sort().join(', ')}.`, `Неизвестные поля: ${unknown.sort().join(', ')}.`), 400);
  if (!REQUIREMENT_ACTS.includes(a.do as RequirementAct)) throw new Refusal('invalid_body', t(`Expected an object with do: ${REQUIREMENT_ACTS.join(', ')}.`, `Ожидается объект с полем do: ${REQUIREMENT_ACTS.join(', ')}.`), 400);
  const r = board.requirements?.list.find((x) => x.id === id);
  if (r === undefined) throw new Refusal('requirement_not_found', t(`There is no requirement ${id} in this project.`, `Требования ${id} в этом проекте нет.`), 404);
  if (r.dropped !== undefined || (a.was !== undefined && a.was !== r.text)) {
    throw new Refusal('requirement_changed', t(`${id} has been changed meanwhile. Look at it as it is now and try again.`, `${id} тем временем изменили. Посмотрите, как оно звучит теперь, и повторите.`), 409);
  }
  if (a.card !== undefined && ![...board.cards, ...board.archive, ...board.trash].some((c) => c.id === a.card)) {
    throw new Refusal('card_not_found', t(`There is no card ${String(a.card).slice(0, 20)} in this project.`, `Карточки ${String(a.card).slice(0, 20)} в этом проекте нет.`), 404);
  }
  const why = () => cleanReason(a.reason, () => new Refusal('reason_required', t('Say in one line what has changed.', 'Скажите одной строкой, что изменилось.')));
  const card = a.card === undefined ? {} : { card: a.card as string };
  if (a.do === 'drop') {
    r.dropped = { at: now, reason: why(), ...card };
    return r;
  }
  const text = typeof a.text === 'string' ? line(a, 'text', LIMITS.criterion, t('A requirement', 'Требование')) : '';
  if (!/[\p{L}\p{N}]/u.test(text)) throw new Refusal('text_required', t('Say what has to hold now.', 'Скажите, что должно держаться теперь.'));
  if (text === r.text) throw new Refusal('nothing_to_change', t('These are the same words. Write what has to hold now.', 'Это те же слова. Напишите, что должно держаться теперь.'));
  if (requirementsIn(board, r.section).some((x) => x.text === text)) throw new Refusal('same_requirement', t('This section already has a requirement with these words.', 'В этом разделе уже есть требование с такими словами.'));
  r.changes = [...(r.changes ?? []), { at: now, reason: why(), was: r.text, ...card }];
  r.text = text;
  return r;
}
