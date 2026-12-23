// The activity log as a person reads it: not a line per write but a story per card and day. Pure functions.

import type { ActivityEntry } from '../../server/activity';
import { t } from '../i18n/index.ts';

export interface DigestStep {
  readonly action: string;
  /** Where the card was moved; `null`: not a move, or only its place in the column changed. */
  readonly to: string | null;
  readonly times: number;
}

export interface DigestItem {
  readonly key: string;
  readonly day: string;
  /** `null`: the board itself (a limit, a push). */
  readonly card: string | null;
  readonly human: boolean;
  readonly who: string | null;
  readonly model: string | null;
  readonly since: string;
  readonly until: string;
  /** Oldest first, repeats counted. */
  readonly steps: readonly DigestStep[];
  readonly refusals: ReadonlyArray<{ readonly code: string; readonly times: number }>;
  /** Something in it happened after the last visit. */
  readonly fresh: boolean;
}

/** Reading the journal changes nothing a person would look for. */
const SILENT = new Set(['ack']);

/** An edit can carry a new stage as well ("added criteria and moved to Discovery"), and for a reader that is a move. */
const movedTo = (e: ActivityEntry): string | null => ((e.action === 'move' || e.action === 'update') && e.from !== null && e.from !== e.to ? e.to : null);

function stepOf(e: ActivityEntry): { action: string; to: string | null } {
  const to = movedTo(e);
  if (to !== null) return { action: 'move', to };
  return { action: e.action === 'move' ? 'reorder' : e.action, to: null };
}

/** `entries` come newest first, and so do the stories. `seen`: the number of the last entry the person has seen. */
export function digest(entries: readonly ActivityEntry[], seen: number): DigestItem[] {
  interface Draft extends Omit<DigestItem, 'steps' | 'refusals' | 'fresh' | 'since'> {
    since: string;
    steps: DigestStep[];
    refusals: Map<string, number>;
    fresh: boolean;
  }
  const stories = new Map<string, Draft>();
  for (const e of entries) {
    if (SILENT.has(e.action)) continue;
    const day = e.at.slice(0, 10);
    const who = e.agent?.name ?? null;
    const key = [day, e.card ?? '', e.actor, who ?? ''].join('|');
    let story = stories.get(key);
    if (story === undefined) {
      story = { key, day, card: e.card, human: e.actor === 'human', who, model: e.agent?.model ?? null, since: e.at, until: e.at, steps: [], refusals: new Map(), fresh: false };
      stories.set(key, story);
    }
    story.since = e.at;
    if (e.n > seen) story.fresh = true;
    if (e.refused !== null) {
      story.refusals.set(e.refused, (story.refusals.get(e.refused) ?? 0) + 1);
      continue;
    }
    const step = stepOf(e);
    const next = story.steps[0];
    if (next && next.action === step.action && next.to === step.to) story.steps[0] = { ...next, times: next.times + 1 };
    else story.steps.unshift({ ...step, times: 1 });
  }
  return [...stories.values()].map((s) => ({ ...s, refusals: [...s.refusals].map(([code, times]) => ({ code, times })) }));
}

export interface Tally {
  /** Cards that agents changed. */
  readonly byAgents: number;
  /** Cards agents handed over for a check. */
  readonly handedOver: number;
  readonly accepted: number;
  readonly refused: number;
}

/** What has happened after the entry `seen`. */
export function tally(entries: readonly ActivityEntry[], seen: number): Tally {
  const cards = { agents: new Set<string>(), verify: new Set<string>(), release: new Set<string>() };
  let refused = 0;
  for (const e of entries) {
    if (e.n <= seen || SILENT.has(e.action)) continue;
    if (e.refused !== null) {
      refused += 1;
      continue;
    }
    if (e.card === null) continue;
    if (e.actor === 'agent') cards.agents.add(e.card);
    if (e.actor === 'agent' && movedTo(e) === 'verify') cards.verify.add(e.card);
    if (movedTo(e) === 'release') cards.release.add(e.card);
  }
  return { byAgents: cards.agents.size, handedOver: cards.verify.size, accepted: cards.release.size, refused };
}

/** Why a rule said no, in words. The log keeps only the code. */
export function refusalWords(code: string): string {
  const words: Record<string, string> = {
    human_only: t('only a human decides this', 'это решает только человек'),
    word_required: t("a human's words about the card were not quoted", 'не процитированы слова человека о карточке'),
    card_taken: t('another agent is at work on the card', 'карточка в работе у другого агента'),
    stale_version: t('the board had been changed meanwhile', 'доску тем временем изменили'),
    stale_card: t('the card had been changed meanwhile', 'карточку тем временем изменили'),
    criteria_required: t('no acceptance criteria', 'нет критериев приёмки'),
    criteria_open: t('not every criterion is checked', 'отмечены не все критерии'),
    artifacts_required: t('the documents of the stage are not finished', 'документы для стадии не готовы'),
    wip_limit: t('the stage is full', 'стадия заполнена'),
    release_from_verify: t('Release is entered only from Verify', 'в Release входят только из Verify'),
    retro_from_release: t('Retro is entered only from Release', 'в Retro входят только из Release'),
    archive_only_accepted: t('only accepted work goes to the archive', 'в архив уходит только принятое'),
    git_refused: t('git did not do it', 'git этого не сделал'),
    git_changed: t('the files had been changed meanwhile', 'файлы тем временем изменили'),
    other_agent_required: t('another agent has to check this criterion', 'этот критерий проверяет другой агент'),
    result_required: t('it was not said what the check gave', 'не сказано, что дала проверка'),
    reason_required: t('no reason was given', 'не названа причина'),
    return_reason_required: t('it was not said what has to be redone', 'не сказано, что переделать'),
    title_required: t('the card had no title', 'у карточки нет названия'),
    create_in_inbox: t('a new card starts in Inbox', 'новая карточка заводится в Inbox'),
    card_accepted: t('the card is accepted already', 'карточка уже принята'),
    agent_only: t('only an agent does this', 'это делает только агент'),
    before_not_in_stage: t('the card it was placed next to had moved', 'соседняя карточка уже в другой стадии'),
    source_immutable: t('where the card came from cannot be changed', 'источник карточки не меняют'),
    nothing_to_change: t('there was nothing to change', 'менять было нечего'),
  };
  if (words[code] !== undefined) return words[code];
  // The code stays visible: with it the rule can be found in docs/DATA-CONTRACT.md.
  if (/_too_long$|^too_/.test(code)) return t(`too long or too many (${code})`, `слишком длинно или слишком много (${code})`);
  if (/^invalid_|^unknown_|^bad_/.test(code)) return t(`the request was wrong (${code})`, `неверный запрос (${code})`);
  return t(`the board did not accept it (${code})`, `доска этого не приняла (${code})`);
}
