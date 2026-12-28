// What has happened to a card, for its window: the reports of its hand-overs, who decided about them, and whether the agent knows that the work came back.
import { useEffect, useState } from 'react';
import { acceptedAlong, acceptedAt, isAccepted, ownDecisionsOf, placeTitle } from '../domain/board';
import type { Board, Card, StageMove } from '../domain/board';
import { checkAddressesOf } from '../domain/record';
import { backIn, sameTime } from '../domain/waiting';
import { api } from '../api/client';
import type { HandOver, SinceReturn } from '../api/client';
import { count, t } from '../i18n';
import { agentName } from './whoDid';

export interface Story {
  /** The newest first. */
  readonly list: readonly HandOver[];
  /** The agents that did the work. */
  readonly authors: readonly string[];
  /** What was written since the work came back the last time; `null`: the log does not have that return. */
  readonly since: SinceReturn | null;
  /** `updated_at` of the card it was read for. */
  readonly of: string;
  readonly error: string | null;
}

/** Read from the database of the board when the card is opened, and anew when it changes or an agent takes it or leaves it. `null`: not here yet. */
export function useStory(tenant: string, card: Pick<Card, 'id' | 'updated_at'> | null, held = false): Story | null {
  const [read, setRead] = useState<{ readonly of: string; readonly story: Story } | null>(null);
  const [id, changed] = [card?.id, card?.updated_at];
  const of = `${tenant}/${id}`;
  useEffect(() => {
    if (id === undefined || changed === undefined) return undefined;
    let left = false;
    const keep = (story: Story) => left || setRead({ of: `${tenant}/${id}`, story });
    api.handOvers(tenant, id).then(
      ({ hand_overs: list, authors, since_return: since }) => keep({ list, authors: authors ?? [], since: since ?? null, of: changed, error: null }),
      (e: unknown) => keep({ list: [], authors: [], since: null, of: changed, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      left = true;
    };
  }, [tenant, id, changed, held]);
  // What was read about another card says nothing about this one.
  return read?.of === of ? read.story : null;
}

/** One hand-over. `own`: what the agent decided by itself, an empty list if it said that there was nothing; `null`: it was not asked. */
export interface Told {
  readonly at: string;
  readonly own: readonly string[] | null;
  readonly said: HandOver | null;
}

/**
 * The hand-overs of the card, the newest first. The database keeps them; the card itself has what was decided without the human, also from the time
 * before there was a database, and an empty list where the agent said that there was nothing.
 */
export function toldOf(card: Pick<Card, 'history'>, list: readonly HandOver[]): Told[] {
  const own = ownDecisionsOf(card);
  // Work of that time got its line in the database when it was sent back or accepted: another moment, the same words.
  const kept = (o: (typeof own)[number]) => list.some((h) => sameTime(h.at, o.at) || (o.list.length > 0 && JSON.stringify(h.own_decisions) === JSON.stringify(o.list)));
  return [
    ...list.map((h): Told => ({ at: h.at, own: h.own_decisions.length > 0 ? h.own_decisions : (own.find((o) => sameTime(h.at, o.at))?.list ?? null), said: h })),
    ...own.filter((o) => !kept(o)).map((o): Told => ({ at: o.at, own: o.list, said: null })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A person of a board that several people work on. */
interface Person {
  readonly person?: string | null;
  readonly yours?: boolean;
}
/** Where one person works, it is always the reader; elsewhere "you" is only said to the one who did it. */
export const personName = (p: Person): string => (p.person === undefined || p.yours ? t('You', 'Вы') : (p.person ?? t('A person', 'Человек')));

/** Who took this decision; `null` where one person works, because there it goes without saying, and where nobody knows. */
export function deciderOf(list: readonly HandOver[], at: string): string | null {
  const by = list.find((h) => sameTime(h.outcome_at, at))?.decided_by;
  if (by === undefined) return null;
  return by.agent === null ? personName(by) : agentName(by.agent);
}

/** "together with 5 other cards": one press has accepted all of them. `null`: it was accepted by itself. */
export function alongWords(card: Pick<Card, 'history'>): string | null {
  const others = acceptedAlong(card);
  return others === 0 ? null : t(`together with ${count(others, ['other card', 'other cards'], ['', '', ''])}`, `вместе с ${count(others, ['', ''], ['другой задачей', 'другими задачами', 'другими задачами'])}`);
}
/**
 * "Anna · 29.12.2026 · together with 5 other cards"; `null`: not accepted, or nobody can say who did it. `alone`: one person works on this board, and who
 * accepted the work goes without saying, until it was accepted together with other work.
 */
export function acceptedBy(card: Pick<Card, 'stage' | 'history'>, story: Story | null, day: (at: string) => string, alone: boolean): string | null {
  const at = isAccepted(card.stage) ? acceptedAt(card) : null;
  if (at === null) return null;
  const along = alongWords(card);
  const who = deciderOf(story?.list ?? [], at) ?? (along !== null && alone ? t('You', 'Вы') : null);
  return who === null ? null : [who, day(at), along].filter((x) => x !== null).join(' · ');
}

/**
 * What the log says since this very return. It may not have it: the return was made on another computer, or the log was read before it. It may also end before
 * the card does: an agent has answered on another computer. The time in the log is of the same moment or a little later than that on the card.
 */
function sinceOf(story: Story | null, card: Pick<Card, 'updated_at'>, back: StageMove): SinceReturn | null {
  const since = story?.since ?? null;
  if (story === null || since === null || Date.parse(since.at) < Date.parse(back.at)) return null;
  // While the log is being read anew, what it has said before still holds.
  return story.of === card.updated_at && Date.parse(since.until) < Date.parse(card.updated_at) ? null : since;
}
/** Nothing at all has been written on the card since then. The card says it by itself, before the log is read. */
const untouched = (card: Pick<Card, 'updated_at'>, back: StageMove): boolean => Date.parse(card.updated_at) <= Date.parse(back.at);

/**
 * The same, while only the human knows about it: no agent has read the line about it in the journal, taken the card or written to it. The board cannot
 * wake an agent. When nobody can say it, nothing is said.
 */
export function unheardOf(board: Pick<Board, 'journal'>, card: Pick<Card, 'id' | 'history' | 'updated_at'>, held: boolean, story: Story | null): StageMove | null {
  const back = backIn(card);
  if (back === null || held) return null;
  if (!board.journal.some((j) => j.kind === 'move' && j.card === card.id && j.to === back.to && sameTime(j.at, back.at))) return null;
  const heard = sinceOf(story, card, back)?.heard ?? !untouched(card, back);
  return heard ? null : back;
}

/** "State" and "Next" written before the work came back speak of a hand-over that is over. When nobody can say when they were written, they stay. */
export function isOutdated(card: Pick<Card, 'history' | 'updated_at'>, field: 'state' | 'next', story: Story | null): boolean {
  const back = backIn(card);
  if (back === null) return false;
  const since = sinceOf(story, card, back);
  if (since !== null) return !since.fields.includes(field);
  return story === null || untouched(card, back);
}
/** The pages to check the work on, for a card on the board, where its log is not at hand. After a return "Next" still names the page of the last hand-over. */
export function pagesOf(card: Card): string[] {
  const back = backIn(card);
  return checkAddressesOf(back !== null && untouched(card, back) ? { record: card.record } : card);
}

/** For the chat of an agent that is to look at the work of another. */
export const checkWords = (project: string, id: string): string =>
  t(`Check card ${id} on the board, project "${project}": go through its criteria and write down what you got.`, `Проверь карточку ${id} на доске, проект "${project}": пройди по критериям и запиши, что получилось.`);

/** What the human has typed, ended as they ended it. */
const sentence = (said: string): string => (/[.!?]$/.test(said) ? said : `${said}.`);

/** For the chat of the agent whose question has been answered. The question itself it has asked and knows. */
export const answerWords = (project: string, id: string, answer: string): string =>
  t(`The answer on card ${id}, project "${project}": ${sentence(answer.trim())} Read the card and go on.`, `Ответ по карточке ${id}, проект "${project}": ${sentence(answer.trim())} Прочитай карточку и продолжай.`);

/** Where a card stands when an agent goes on with it. */
const GOES_ON: readonly string[] = ['plan', 'build'];

/** For the chat of the agent whose work came back. Sent further back than to Plan, it is not to go on at once. */
export function backWords(project: string, card: Pick<Card, 'id' | 'stage'>, reason: string | undefined): string {
  const said = reason?.trim() ?? '';
  const why = (en: string, ru: string): string => (said === '' ? '' : ` ${t(en, ru)}: ${sentence(said)}`);
  return GOES_ON.includes(card.stage)
    ? t(`Card ${card.id} is back in work, project "${project}".`, `Карточка ${card.id} вернулась в работу, проект "${project}".`) + why('What to redo', 'Что переделать') + t(' Read the card and go on.', ' Прочитай карточку и продолжай.')
    : t(`Card ${card.id} is back in ${placeTitle(card.stage)}, project "${project}".`, `Карточка ${card.id} вернулась в ${placeTitle(card.stage)}, проект "${project}".`) + why('Why', 'Почему') + t(' Read the card.', ' Прочитай карточку.');
}

/** Who has to tell the agent: it hears its own person. `person`: somebody else, by their name, or `null` when nobody knows who; left out, the reader. */
export function hears(name: string | null | undefined, person?: string | null): string {
  const agent = name ? agentName(name) : t('The agent', 'Агент');
  if (person === undefined) return t(`${agent} will know it when you say so in the chat.`, `${agent} узнает об этом, когда вы напишете ему в чат.`);
  return person === null ? t(`${agent} will know it when it is told in the chat.`, `${agent} узнает об этом, когда ему напишут в чат.`) : t(`${agent} will know it when ${person} says so in the chat.`, `${agent} узнает об этом, когда ${person} напишет ему в чат.`);
}
/**
 * The same about the agent that handed this card over. `alone`: one person works on this board. On another one nobody is named until the answer is here,
 * and whoever has moved the card by hand is not the person of the agent that did the work.
 */
export function hearsOf(story: Story | null, alone: boolean): string {
  const last = story?.list[0];
  const by = last !== undefined && last.agent !== null ? last.handed_by : undefined;
  return hears(last?.agent ?? (story?.authors.length === 1 ? story.authors[0] : undefined), alone || by?.yours ? undefined : (by?.person ?? null));
}
