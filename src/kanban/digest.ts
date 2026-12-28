// The activity log as a person reads it: not a line per write but a story per card, or milestone, and day. Pure functions.

import type { ActivityEntry } from '../../server/activity';
import { isAlong } from '../domain/timeline.ts';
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
  /** `null`: a milestone, or the board itself (a limit, a push, a pause). */
  readonly card: string | null;
  readonly milestone: string | null;
  readonly human: boolean;
  /** Which of the people it was, on a board that several work on. */
  readonly person?: string | null;
  readonly yours?: boolean;
  /** The name of the agent as it gave it. */
  readonly who: string | null;
  readonly model: string | null;
  readonly since: string;
  readonly until: string;
  /** Oldest first, repeats counted. */
  readonly steps: readonly DigestStep[];
  /** `actions`: what was tried. One code can stand for several rules, and only this tells them apart. */
  readonly refusals: ReadonlyArray<{ readonly code: string; readonly times: number; readonly actions: readonly string[] }>;
  /** Something in it happened after the last visit. */
  readonly fresh: boolean;
}

/** Reading the journal changes nothing a person would look for, and the story of a milestone already says what was done to it with its cards. */
const isSilent = (e: ActivityEntry): boolean => e.action === 'ack' || isAlong(e);

/** An edit can carry a new stage as well ("added criteria and moved to Discovery"), and for a reader that is a move. */
const movedTo = (e: ActivityEntry): string | null => ((e.action === 'move' || e.action === 'update') && e.from !== null && e.from !== e.to ? e.to : null);

/** What a person calls it: a move within the column is a change of order, and with the cards a file can bring dates. */
export const actionOf = (e: ActivityEntry): string => (e.action === 'move' && e.from === e.to ? 'reorder' : e.action === 'import' && e.fields.includes('milestones') ? 'import_dates' : e.action);

function stepOf(e: ActivityEntry): { action: string; to: string | null } {
  const to = movedTo(e);
  if (to !== null) return { action: 'move', to };
  return { action: e.action === 'move' ? 'reorder' : actionOf(e), to: null };
}

/** `entries` come newest first, and so do the stories. `seen`: the number of the last entry the person has seen. */
export function digest(entries: readonly ActivityEntry[], seen: number): DigestItem[] {
  interface Draft extends Omit<DigestItem, 'steps' | 'refusals' | 'fresh' | 'since'> {
    since: string;
    steps: DigestStep[];
    refusals: Map<string, { times: number; actions: Set<string> }>;
    fresh: boolean;
  }
  const stories = new Map<string, Draft>();
  for (const e of entries) {
    if (isSilent(e)) continue;
    const day = e.at.slice(0, 10);
    const who = e.agent?.name ?? null;
    const human = e.actor === 'human';
    const person = human && e.person !== undefined ? { person: e.person, yours: e.yours ?? false } : {};
    // What two people did to one card on one day is two stories.
    const key = [day, e.card ?? e.milestone ?? '', e.actor, who ?? '', ...(human ? [e.yours ?? '', e.person ?? ''] : [])].join('|');
    let story = stories.get(key);
    if (story === undefined) {
      story = { key, day, card: e.card, milestone: e.milestone ?? null, human, ...person, who, model: e.agent?.model ?? null, since: e.at, until: e.at, steps: [], refusals: new Map(), fresh: false };
      stories.set(key, story);
    }
    story.since = e.at;
    if (e.n > seen) story.fresh = true;
    if (e.refused !== null) {
      const refusal = story.refusals.get(e.refused) ?? { times: 0, actions: new Set<string>() };
      story.refusals.set(e.refused, { times: refusal.times + 1, actions: refusal.actions.add(e.action) });
      continue;
    }
    const step = stepOf(e);
    const next = story.steps[0];
    if (next && next.action === step.action && next.to === step.to) story.steps[0] = { ...next, times: next.times + 1 };
    else story.steps.unshift({ ...step, times: 1 });
  }
  return [...stories.values()].map((s) => ({ ...s, refusals: [...s.refusals].map(([code, r]) => ({ code, times: r.times, actions: [...r.actions] })) }));
}

export interface Tally {
  /** Cards that agents changed. */
  readonly byAgents: number;
  /** Cards agents handed over for a check. */
  readonly handedOver: number;
  /** Questions of agents to the human. */
  readonly asked: number;
  readonly accepted: number;
  readonly refused: number;
}

/** What has happened after the entry `seen`. */
export function tally(entries: readonly ActivityEntry[], seen: number): Tally {
  const cards = { agents: new Set<string>(), verify: new Set<string>(), release: new Set<string>() };
  let refused = 0;
  let asked = 0;
  for (const e of entries) {
    if (e.n <= seen || isSilent(e)) continue;
    if (e.refused !== null) {
      refused += 1;
      continue;
    }
    if (e.card === null) continue;
    if (e.action === 'ask') asked += 1;
    if (e.actor === 'agent') cards.agents.add(e.card);
    if (e.actor === 'agent' && movedTo(e) === 'verify') cards.verify.add(e.card);
    if (movedTo(e) === 'release') cards.release.add(e.card);
  }
  return { byAgents: cards.agents.size, handedOver: cards.verify.size, asked, accepted: cards.release.size, refused };
}

/** How many times a rule said no in these stories: one line can hold several refusals. */
export const refusalsIn = (stories: ReadonlyArray<Pick<DigestItem, 'refusals'>>): number => stories.reduce((n, s) => s.refusals.reduce((m, r) => m + r.times, n), 0);

/** What can be said about the log: its chain is whole, it breaks somewhere, or it has none, as on a server, and nothing is said. */
export const chainOf = ({ broken_at }: { readonly broken_at?: number | null }): 'whole' | 'broken' | 'none' => (broken_at === undefined ? 'none' : broken_at === null ? 'whole' : 'broken');

const ofTimeline = (action: string): boolean => action.startsWith('timeline');

/** Why a rule said no, in words. The log keeps only the code; `actions`: what was tried. */
export function refusalWords(code: string, actions: readonly string[] = []): string {
  if (code === 'title_required' && actions.length > 0 && actions.every(ofTimeline)) return t('it was not said what will be ready', 'не сказано, что будет готово');
  const words: Record<string, string> = {
    human_only: t('only a person decides this', 'это решает только человек'),
    word_required: t("a person's words about the card were not quoted", 'не процитированы слова человека о карточке'),
    card_taken: t('another agent is at work on the card', 'карточка в работе у другого агента'),
    stale_version: t('the board had been changed meanwhile', 'доску тем временем изменили'),
    stale_card: t('the card had been changed meanwhile', 'карточку тем временем изменили'),
    criteria_required: t('no acceptance criteria', 'нет критериев приёмки'),
    criteria_open: t('not every criterion is checked', 'отмечены не все критерии'),
    // Only in lines of an older log: the board asks for no documents any more.
    artifacts_required: t('the documents of the stage were not finished', 'не были готовы документы для стадии'),
    report_required: t('it was not said what was done and what the review found', 'не сказано, что сделано и что нашло ревью'),
    report_too_long: t('the report was too long', 'отчёт слишком длинный'),
    wip_limit: t('the stage is full', 'стадия заполнена'),
    release_from_verify: t('Release is entered only from Verify', 'в Release входят только из Verify'),
    retro_from_release: t('Retro is entered only from Release', 'в Retro входят только из Release'),
    archive_only_accepted: t('only accepted work goes to the archive', 'в архив уходит только принятое'),
    git_refused: t('git did not do it', 'git этого не сделал'),
    git_changed: t('the files had been changed meanwhile', 'файлы тем временем изменили'),
    other_agent_required: t('another agent has to check this criterion', 'этот критерий проверяет другой агент'),
    result_required: t('it was not said what the check gave', 'не сказано, что дала проверка'),
    criteria_unanswered: t('it was not said what came out on every criterion', 'не сказано, что вышло по каждому критерию'),
    requirements_unanswered: t('it was not said whether what was accepted before still holds', 'не сказано, держится ли принятое раньше'),
    requirement_broken: t('the work breaks what was accepted before', 'работа ломает принятое раньше'),
    requirement_changed: t('the requirement had been changed meanwhile', 'требование тем временем изменили'),
    requirement_not_found: t('there is no such requirement', 'такого требования нет'),
    no_such_requirement: t('the card does not answer for this requirement', 'карточка за это требование не отвечает'),
    same_requirement: t('the section already has such a requirement', 'такое требование в разделе уже есть'),
    text_required: t('it was not said what has to hold now', 'не сказано, что должно держаться теперь'),
    own_decisions_required: t('it was not said what the agent decided by itself', 'не сказано, что агент решил сам'),
    reason_required: t('no reason was given', 'не названа причина'),
    answer_required: t('there was no answer in it', 'в ответе ничего не было'),
    return_reason_required: t('it was not said what has to be redone', 'не сказано, что переделать'),
    title_required: t('the card had no title', 'у карточки нет названия'),
    create_in_inbox: t('a new card starts in Inbox', 'новая карточка заводится в Inbox'),
    card_accepted: t('the card is accepted already', 'карточка уже принята'),
    agent_only: t('only an agent does this', 'это делает только агент'),
    before_not_in_stage: t('the card it was placed next to had moved', 'соседняя карточка уже в другой стадии'),
    source_immutable: t('where the card came from cannot be changed', 'источник карточки не меняют'),
    nothing_to_change: t('there was nothing to change', 'менять было нечего'),
    work_stopped: t('the work is stopped by a pause or a cancellation', 'работа остановлена: пауза или отмена'),
    invalid_milestone: t('there is no such milestone', 'такой точки нет'),
    milestone_closed: t('the milestone is reached or cancelled already', 'точка уже пройдена или отменена'),
    milestone_has_work: t('there is accepted work in the milestone', 'в точке есть принятая работа'),
    cards_open: t('not all cards of the milestone are accepted', 'приняты не все карточки точки'),
    not_closed: t('the milestone is neither reached nor cancelled', 'точка и так в работе'),
    cause_required: t('the date is pinned, and it was not said why it moves', 'дата закреплена, а причина сдвига не названа'),
    invalid_cause: t('there is no such cause', 'такой причины сдвига нет'),
    nothing_to_explain: t('there was no change of the date without a cause', 'сдвига без причины не было'),
    day_required: t('it was not said on which day it happened', 'не сказано, в какой день это случилось'),
    day_ahead: t('the day it happened has not come yet', 'день, когда это случилось, ещё не наступил'),
    same_date: t('the milestone is due on this day already', 'у точки и так эта дата'),
    date_passed: t('this day has passed', 'этот день уже прошёл'),
    date_out_of_range: t('this day is too far away', 'этот день слишком далеко'),
    pause_overlaps: t('there is a pause on these days already', 'на эти дни пауза уже стоит'),
    not_paused: t('the project is not paused', 'проект не на паузе'),
    already_cancelled: t('the project is cancelled already', 'проект уже отменён'),
    not_cancelled: t('the project is not cancelled', 'проект не отменён'),
    too_many_milestones: t('there are too many milestones', 'точек слишком много'),
    too_many_shifts: t('the date was changed too many times', 'дату меняли слишком много раз'),
    too_many_pauses: t('there are too many pauses', 'пауз слишком много'),
  };
  if (words[code] !== undefined) return words[code];
  // The code stays visible: with it the rule can be found in docs/DATA-CONTRACT.md.
  if (/_too_long$|^too_/.test(code)) return t(`too long or too many (${code})`, `слишком длинно или слишком много (${code})`);
  if (/^invalid_|^unknown_|^bad_/.test(code)) return t(`the request was wrong (${code})`, `неверный запрос (${code})`);
  return t(`the board did not accept it (${code})`, `доска этого не приняла (${code})`);
}

export interface RuleHint {
  readonly term: string;
  readonly text: string;
}

/** Only a human does this: which rule it was depends on what the agent tried. */
function humanRule(action: string, dated: boolean): RuleHint {
  if (ofTimeline(action)) {
    return {
      term: t('Milestones and dates', 'Точки и сроки'),
      text: t(
        'Always on: milestones, their dates and a pause of the project are set by you, on this page. An agent only puts cards into a milestone.',
        'Не отключается: точки, их даты и паузу проекта ставите вы, на этой странице. Агент только добавляет карточки в точку.',
      ),
    };
  }
  if (action.startsWith('requirement')) {
    return {
      term: t('What was accepted', 'Принятые требования'),
      text: t('Always on: a requirement is changed or dropped by you, on the tab "Requirements".', 'Не отключается: изменить или снять требование можете вы, на вкладке "Требования".'),
    };
  }
  switch (action) {
    case 'move':
      return {
        term: t('Who accepts work', 'Кто принимает работу'),
        text: t(
          'Always on: you move the card to Release yourself. Nothing said in a chat does it for you, and accepted work is taken back only by you.',
          'Не отключается: в Release карточку переводите вы сами. Слова в чате этого не заменяют, и вернуть принятое можете только вы.',
        ),
      };
    case 'update':
      return {
        term: t('Edits of a card', 'Правка карточки'),
        text: dated
          ? t(
              'Always on. Do it yourself: criteria, task size, data class, who accepts and another milestone with the pencil in the card window, who checks in the table of that window.',
              'Не отключается. Сделайте это сами: критерии, размер, класс данных, кто принимает и другую точку - карандашом в окне карточки, кто проверяет - в таблице этого окна.',
            )
          : t(
              'Always on. Do it yourself: criteria, task size, data class and who accepts with the pencil in the card window, who checks in the table of that window.',
              'Не отключается. Сделайте это сами: критерии, размер, класс данных и кто принимает - карандашом в окне карточки, кто проверяет - в таблице этого окна.',
            ),
      };
    case 'commit':
    case 'push':
      return { term: t('Commit and push', 'Коммит и отправка'), text: t('Always on: you make them, on this page.', 'Не отключается: их делаете вы, на этой странице.') };
    default:
      return { term: t('Only a person', 'Только человек'), text: t('Always on: do it yourself, on this page.', 'Не отключается: сделайте это сами, на этой странице.') };
  }
}

/**
 * Whether a rule that said no can be changed, and where. Nothing for a request that was simply wrong: there is no rule of the
 * process behind it. `dated`: the project has a timeline.
 */
export function ruleHints(code: string, actions: readonly string[], dated = false): RuleHint[] {
  const order = { term: t('Order of the stages', 'Порядок стадий'), text: t('Always on: it is the same for every card.', 'Не отключается: он один для всех карточек.') };
  const hints: Record<string, RuleHint> = {
    wip_limit: { term: t('Stage limit', 'Лимит стадии'), text: t('You can change it: the pencil in the header of Plan or Build.', 'Меняется: карандаш в шапке Plan или Build.') },
    other_agent_required: { term: t('Who checks', 'Кто проверяет'), text: t('You can change it in the table of the card window: "Who checks".', 'Меняется в таблице окна карточки: "Кто проверяет".') },
    report_required: {
      term: t("Agent's report", 'Отчёт агента'),
      text: t(
        'What it has to say depends on the task size and the data class. You can change both: the pencil in the card window.',
        'Что в нём нужно, зависит от размера задачи и класса данных. То и другое меняется: карандаш в окне карточки.',
      ),
    },
    card_taken: {
      term: t('One agent per card', 'Один агент на карточку'),
      text: t(
        'Always on. To take the agent off, press "Free the card" in the card window. Two hours after it was last active the card is free by itself.',
        'Не отключается. Снять агента: "Освободить" в окне карточки. Через два часа после его последнего действия карточка свободна сама.',
      ),
    },
    criteria_required: {
      term: t('Criteria', 'Критерии'),
      text: t('Always on: a card without a criterion stays in Inbox. You or an agent can add one.', 'Не отключается: карточка без критерия остаётся в Inbox. Добавить его можете вы или агент.'),
    },
    criteria_open: {
      term: t('Criteria', 'Критерии'),
      text: t(
        'Always on: Release needs every criterion checked. You can take a needless one out: the pencil in the card window.',
        'Не отключается: для Release нужны все отметки. Лишний критерий можете убрать вы: карандаш в окне карточки.',
      ),
    },
    result_required: {
      term: t('Result of a check', 'Результат проверки'),
      text: t('Always on: an agent that checks a criterion says what it got.', 'Не отключается: агент, который отмечает критерий, пишет, что получил.'),
    },
    criteria_unanswered: {
      term: t('Every criterion', 'Каждый критерий'),
      text: t(
        'Always on: an agent hands the card over when it has said what came out on every criterion, and after a return it checks them again.',
        'Не отключается: агент сдаёт карточку, когда сказал, что вышло по каждому критерию, а после возврата проверяет их заново.',
      ),
    },
    requirements_unanswered: {
      term: t('What was accepted before', 'Принятое раньше'),
      text: t(
        'Always on while something is pinned in the section: an agent says of each requirement whether it still holds. You can drop one on the tab "Requirements".',
        'Не отключается, пока в разделе что-то закреплено: агент говорит о каждом требовании, держится ли оно. Снять требование можете вы, на вкладке "Требования".',
      ),
    },
    own_decisions_required: {
      term: t('What the agent decided', 'Что агент решил сам'),
      text: t('Always on: the agent says it when it hands the card over, and you read it in the card window.', 'Не отключается: агент говорит это, когда сдаёт карточку, а вы читаете в её окне.'),
    },
    return_reason_required: {
      term: t('Reason of a return', 'Причина возврата'),
      text: t('Always on: without it the agent does not know what to redo.', 'Не отключается: без неё агент не узнает, что переделать.'),
    },
    reason_required: {
      term: t('Reason', 'Причина'),
      text: actions.some(ofTimeline)
        ? t('Always on: agents read why the work has stopped.', 'Не отключается: из неё агенты узнают, почему работа остановлена.')
        : t('Always on: whoever comes back to the card reads it.', 'Не отключается: её прочтёт тот, кто вернётся к карточке.'),
    },
    card_accepted: {
      term: t('Accepted work', 'Принятая работа'),
      text: t('Always on. You can take the card back: drag it to Build and say why.', 'Не отключается. Вернуть карточку можете вы: перетащите её в Build и напишите причину.'),
    },
    archive_only_accepted: { term: t('Archive', 'Архив'), text: t('Always on: what will not be done goes to the trash.', 'Не отключается: то, что делать не будут, убирают в корзину.') },
    work_stopped: {
      term: t('Pause and cancellation', 'Пауза и отмена'),
      text: t(
        'It holds until you resume or bring back the project, or reopen the milestone, on the tab Timeline. What is in Build may be finished and handed over meanwhile.',
        'Действует, пока вы не продолжите или не вернёте проект либо не вернёте точку в работу на вкладке "Сроки". То, что уже в Build, тем временем можно доделать и сдать.',
      ),
    },
    milestone_closed: {
      term: t('Milestones that are over', 'Закрытые точки'),
      text: t('Always on: nothing is added to them. You can reopen one in its menu.', 'Не отключается: к ним ничего не добавляют. Вернуть точку в работу можно в её меню.'),
    },
    cards_open: {
      term: t('A milestone is reached', 'Точка пройдена'),
      text: t('Always on: all its cards have to be accepted. You can take out a card that is not needed.', 'Не отключается: должны быть приняты все её карточки. Лишнюю карточку можно убрать из точки.'),
    },
    milestone_has_work: {
      term: t('Accepted work', 'Принятая работа'),
      text: t('Always on: such a milestone is not removed. You can cancel it, and it stays in the history.', 'Не отключается: такую точку не удаляют. Её можно отменить, и она останется в истории.'),
    },
    cause_required: {
      term: t('Pinned date', 'Закреплённая дата'),
      text: t('You can unpin it in the menu of the milestone. A pinned date moves only with a cause.', 'Открепить её можно в меню точки. Закреплённую дату сдвигают только с причиной.'),
    },
    release_from_verify: order,
    retro_from_release: order,
    create_in_inbox: order,
  };
  if (code === 'human_only') return [...new Map(actions.map((a) => humanRule(a, dated)).map((h) => [h.term, h])).values()];
  return hints[code] === undefined ? [] : [hints[code]];
}
