// The words of the page about pinned requirements. What they are and where they stand is in domain/requirements.ts.
import { mustHold } from '../domain/board';
import type { Board, Card, Proof, Requirement, RequirementAnswer, Stands } from '../domain/board';
import { setAsideBy } from '../domain/requirements';
import type { Turned } from '../domain/requirements';
import { t } from '../i18n';
import { agentName, sameProgram } from './whoDid';

/**
 * What showed it. A test can be run again, and the word of the agent that did the work cannot: the two are never written alike. `authors`: of work that is
 * not accepted yet, when the board has not said yet whether it was another agent.
 */
export function proofWords(p: Proof, alone: boolean, authors: readonly string[] = []): string {
  if (p.test !== undefined) return t(`test ${p.test}`, `тест ${p.test}`);
  if (p.checked_by === null) return alone ? t('checked by you', 'проверили вы') : t('checked by a person', 'проверил человек');
  // A card older than the names of those who check.
  if (p.checked_by === undefined) return t('nobody knows who checked', 'кто проверял, неизвестно');
  const by = p.checked_by;
  const another = p.other === true || (by !== '' && authors.length > 0 && !sameProgram(by, authors));
  return another ? t(`checked by ${agentName(by)}`, `проверил ${agentName(by)}`) : t('by the word of the agent', 'со слов агента');
}

/** Who changed a requirement: on a board of one person it is the reader. */
export const turnedWords = ({ by, now }: Pick<Turned, 'by' | 'now'>, alone: boolean): string => {
  const what = now === null ? t('dropped', 'снято') : t('changed', 'изменено');
  if (by !== undefined) return `${what}, ${by}`;
  return !alone ? what : now === null ? t('you dropped it', 'сняли вы') : t('you changed it', 'изменили вы');
};

/** One line under "What was accepted before". */
export interface HeldRow {
  readonly key: string;
  readonly text: string;
  readonly state: Stands;
  /** What was got and what showed it, or why nobody knows. */
  readonly answer: RequirementAnswer | null;
  /** What a human has done with it: the answer was to other words, or it is not wanted any more. */
  readonly turned: { readonly words: string; readonly reason: string } | null;
  /** Said before the card was sent back. */
  readonly old: boolean;
  /** The requirement itself, where something can still be done with it here. */
  readonly requirement: Requirement | null;
}

/** Work that is accepted says what it said that day; the rest, what it has to answer for now. */
export function heldRows(board: Board, card: Card, accepted: boolean, alone: boolean): HeldRow[] {
  if (accepted) {
    return (card.requirements ?? []).map((answer, i) => {
      const turn = answer.state === 'broken' ? setAsideBy(board, answer) : undefined;
      return { key: `${answer.id}:${i}`, text: answer.text, state: answer.state, answer, turned: turn === undefined ? null : { words: turnedWords(turn, alone), reason: turn.reason }, old: answer.before_return === true, requirement: null };
    });
  }
  // Sent back, it shows what was said then; handed over again, an old answer is no answer.
  const now = card.stage === 'verify';
  return mustHold(board, card).map(({ requirement: r, answer, state }) => {
    const last = r.changes?.at(-1);
    return {
      key: r.id,
      text: r.text,
      state: now ? state : (answer?.state ?? 'unchecked'),
      answer,
      turned: answer !== null || last === undefined ? null : { words: turnedWords({ by: last.by, now: r.text }, alone), reason: last.reason },
      old: answer?.before_return === true,
      requirement: r,
    };
  });
}
