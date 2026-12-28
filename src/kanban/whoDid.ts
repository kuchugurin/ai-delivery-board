// Who did the work and who checked it, in the words of the line by the buttons. Whoever accepts reads it before the press, so a mark that an agent gave
// to its own work is not to be taken for the check of somebody else.
import { agentTitle, productOf } from '../domain/agents';
import type { Card, Criterion } from '../domain/board';
import { t } from '../i18n';

/** An empty name: the agent did not say it. */
export const agentName = (name: string): string => agentTitle(name) || t('an agent without a name', 'агент без имени');
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${t('and', 'и')} ${names.at(-1)}`);

/** The criterion has been looked at: it holds, or it does not. */
const marked = (c: Criterion): boolean => c.done || c.failed === true;
/** The agent that did the work gave this mark. Without a name nobody can say so. Another name is said as it is: "claude-reviewer" chose it to be told apart. */
const itself = (by: string | null | undefined, authors: readonly string[]): boolean => typeof by === 'string' && by !== '' && authors.some((a) => agentTitle(a) === agentTitle(by));
/** The program that did the work, whatever it calls itself here: for the rules it is not another agent. */
export const sameProgram = (by: string | null | undefined, authors: readonly string[]): boolean => typeof by === 'string' && by !== '' && authors.some((a) => productOf(a) === productOf(by));

/** Those who gave the marks, each of them once and people last. `null`: a card from before this was kept. */
function checkersOf(card: Pick<Card, 'criteria'>): (string | null)[] | null {
  const by = card.criteria.filter(marked).map((c) => c.checked_by);
  if (by.some((x) => x === undefined)) return null;
  const agents = new Map(by.flatMap((x) => (typeof x === 'string' ? [[agentTitle(x), x] as const] : [])));
  return [...agents.values(), ...(by.includes(null) ? [null] : [])];
}

/** `alone`: whoever is a person on this board is the reader. On a server a mark of a person is kept without the name. */
const nameOf = (by: string | null, alone: boolean): string => (by === null ? (alone ? t('you', 'вы') : t('a person', 'человек')) : agentName(by));

/** Nobody but the program that did the work has looked at it, whatever names it has done that under. */
export function onlyItself(card: Pick<Card, 'criteria'>, authors: readonly string[]): boolean {
  const checkers = checkersOf(card) ?? [];
  return new Set(authors.map(productOf)).size === 1 && checkers.length > 0 && checkers.every((by) => sameProgram(by, authors));
}

/** Handed over, and another agent is still to look at it: a criterion was left for one, or nobody but the agent that did the work has checked anything. */
export const waitsForAnother = (card: Pick<Card, 'stage' | 'criteria'>, authors: readonly string[]): boolean =>
  card.stage === 'verify' && (card.criteria.some((c) => c.check_by === 'other_agent' && (!c.done || c.before_return === true)) || onlyItself(card, authors));

/** "Done by Claude Code, checked by Codex". `null`: nothing is known, or nobody has done anything yet. */
export function whoDid(card: Pick<Card, 'criteria'>, authors: readonly string[], alone: boolean): string | null {
  const did = listed(authors.map(agentName));
  const checkers = checkersOf(card) ?? [];
  if (authors.length === 1 && checkers.length > 0 && checkers.every((by) => itself(by, authors))) return t(`Done and checked by ${did}`, `Сделал и проверил ${did}`);
  // With one author "itself" says it better than the same name twice.
  const self = authors.length === 1 && checkers.some((by) => itself(by, authors));
  const others = checkers.filter((by) => !(self && itself(by, authors)));
  const agents = others.filter((by) => by !== null).map(agentName);
  const names = [...agents, ...(self ? [t('itself', 'он сам')] : []), ...(others.includes(null) ? [nameOf(null, alone)] : [])];
  const many = names.length > 1 || (alone && others.includes(null));
  if (authors.length === 0) return names.length === 0 ? null : t(`Checked by ${listed(names)}`, `${many ? 'Проверили' : 'Проверил'} ${listed(names)}`);
  const done = t(`Done by ${did}`, `${authors.length > 1 ? 'Сделали' : 'Сделал'} ${did}`);
  return names.length === 0 ? done : `${done}${t(', checked by ', many ? ', проверили ' : ', проверил ')}${listed(names)}`;
}

/** Whether the marks were given by different hands: then every criterion says whose it is, and otherwise one line for all of them is enough. */
export const checkedApart = (card: Pick<Card, 'criteria'>): boolean => new Set(card.criteria.filter((c) => c.checked_by !== undefined).map((c) => (typeof c.checked_by === 'string' ? agentTitle(c.checked_by) : null))).size > 1;

/** Under one criterion: whose the mark or the words are. When several did the work, "the agent that did it" would be any of them: then the name is said. */
export function checkedBy(c: Criterion, authors: readonly string[], alone: boolean): string | null {
  if (c.checked_by === undefined) return null;
  const who = nameOf(c.checked_by, alone);
  if (!marked(c)) return t(`written by ${who}`, `${c.checked_by === null && alone ? 'записали' : 'записал'} ${who}`);
  if (authors.length === 1 && itself(c.checked_by, authors)) return t('checked by the agent that did the work', 'проверил сам исполнитель');
  return t(`checked by ${who}`, `${c.checked_by === null && alone ? 'проверили' : 'проверил'} ${who}`);
}
