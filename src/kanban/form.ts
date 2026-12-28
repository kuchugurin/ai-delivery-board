// What the card form holds and what it sends. The card may change in the file while the form is open: an agent works on it.
// So the form follows the card in everything the person has not touched, sends only what they have, and says when both
// changed the same field.

import { cardId, goesOn, localIso, milestoneOf, ownDecisionsOf } from '../domain/board';
import type { Board, Card, CardFields, CardPatch, Criterion, StageId } from '../domain/board';
import { lang, t } from '../i18n';

export interface FormState extends Omit<CardFields, 'estimate_tokens' | 'pull_requests' | 'fixes' | 'milestone'> {
  stage: StageId;
  /** The estimate as typed: millions of tokens, a comma or a point. Empty means a forecast from history. */
  estimate: string;
  /** Pull requests as typed: "14, 15". */
  pulls: string;
  /** The card this one repairs, as typed: "K-012" or "12". */
  fixes: string;
  /** The id of its milestone; empty for none. */
  milestone: string;
}
export type FormKey = keyof FormState;

/** "40" or "2.5" (million tokens) to tokens. Empty is `null`, not a number is `undefined`. */
export function parseEstimate(text: string): number | null | undefined {
  const typed = text.trim().replace(',', '.');
  if (typed === '') return null;
  const n = Number(typed);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return undefined;
  return n === 0 ? null : Math.round(n * 1_000_000);
}

/** "14, #15" to numbers; `undefined` when something in it is not a number. */
export function parsePulls(text: string): number[] | undefined {
  const typed = text.split(/[\s,;#]+/).filter(Boolean);
  return typed.every((n) => /^[1-9]\d{0,8}$/.test(n)) ? [...new Set(typed.map(Number))] : undefined;
}

/** "k-12" or "12" to "K-012"; anything else goes to the server as it is, and it says what is wrong. */
export function parseFixes(text: string): string | null {
  const typed = text.trim();
  const n = /^(?:k-?)?0*(\d{1,9})$/i.exec(typed)?.[1];
  return typed === '' ? null : n === undefined ? typed : cardId(Number(n));
}

const estimateText = (tokens: number | null | undefined) => (tokens ? String(tokens / 1_000_000).replace('.', lang() === 'ru' ? ',' : '.') : '');

export const emptyRow = (): Criterion => ({ text: '', done: false });

/** A row as it is sent: every key is there, so that what was emptied in the form is emptied on the card. Saving a title is not a new check of old marks. */
const sentRow = (c: Criterion) => ({ text: c.text, done: c.done, failed: c.failed === true && !c.done, result: c.result ?? '', check_by: c.check_by ?? null, test: c.test ?? '', ...(c.before_return ? { before_return: true } : {}), ...(c.pin ? { pin: true } : {}) });

/** A new mark in the form. The words that came with the last mark go; the ones typed just now stay. */
export function marked(row: Criterion, saved: Criterion | undefined, mark: 'done' | 'failed' | null): Criterion {
  const { failed: _failed, result, test: _test, ...rest } = row;
  return { ...rest, done: mark === 'done', ...(mark === 'failed' ? { failed: true as const } : {}), ...(result === undefined || result === saved?.result ? {} : { result }) };
}

/** Empty rows are not criteria. */
export const cleanCriteria = (rows: readonly Criterion[]) => rows.filter((c) => c.text.trim() !== '');

export function newForm(fields: Partial<CardFields> = {}): FormState {
  const { estimate_tokens, pull_requests, fixes, milestone, ...known } = fields;
  return {
    title: '',
    track: 'small',
    data_class: 'internal',
    criteria: [emptyRow()],
    ok_owner: '',
    date: localIso(new Date()).slice(0, 10),
    state: '',
    next: '',
    section: '',
    record: '',
    stage: 'inbox',
    ...known,
    estimate: estimateText(estimate_tokens),
    pulls: (pull_requests ?? []).join(', '),
    fixes: fixes ?? '',
    milestone: milestone ?? '',
  };
}

export function formOf(card: Card): FormState {
  return {
    title: card.title,
    track: card.track,
    data_class: card.data_class,
    criteria: card.criteria.length ? card.criteria.map((c) => ({ ...c })) : [emptyRow()],
    ok_owner: card.ok_owner,
    date: card.date,
    state: card.state,
    next: card.next,
    section: card.section,
    record: card.record,
    stage: card.stage,
    estimate: estimateText(card.estimate_tokens),
    pulls: (card.pull_requests ?? []).join(', '),
    fixes: card.fixes ?? '',
    milestone: card.milestone ?? '',
  };
}

const KEYS = ['title', 'track', 'data_class', 'criteria', 'ok_owner', 'date', 'stage', 'state', 'next', 'section', 'milestone', 'fixes', 'pulls', 'estimate', 'record'] as const satisfies readonly FormKey[];

/** The fields that say something else in the two forms. */
export function changed(a: FormState, b: FormState): FormKey[] {
  const says = (f: FormState, key: FormKey) => JSON.stringify(key === 'criteria' ? cleanCriteria(f.criteria) : f[key]);
  return KEYS.filter((key) => says(a, key) !== says(b, key));
}

/** The card has changed under the form: `was` is what the form was opened on, `now` is what is in the file. */
export function follow(form: FormState, was: FormState, now: FormState): { readonly form: FormState; readonly clashes: readonly FormKey[] } {
  const typed = new Set(changed(form, was));
  const written = changed(now, was);
  const next = { ...now };
  const keep = <K extends FormKey>(key: K) => {
    next[key] = form[key];
  };
  typed.forEach((key) => keep(key));
  const differ = new Set(changed(next, now));
  return { form: next, clashes: written.filter((key) => typed.has(key) && differ.has(key)) };
}

/** Only what the person changed: the rest of the card belongs to whoever has written it meanwhile. */
export function patchOf(form: FormState, card: FormState): CardPatch {
  const { estimate, pulls, fixes, ...fields } = form;
  const all = { ...fields, criteria: cleanCriteria(form.criteria).map(sentRow) };
  const patch: Record<string, unknown> = {};
  for (const key of changed(form, card)) {
    if (key === 'estimate') patch.estimate_tokens = parseEstimate(estimate) ?? null;
    else if (key === 'pulls') patch.pull_requests = parsePulls(pulls) ?? [];
    else if (key === 'fixes') patch.fixes = parseFixes(fixes);
    else if (key === 'milestone') patch.milestone = form.milestone || null;
    else patch[key] = all[key];
  }
  return patch as CardPatch;
}

/** The milestone that a repair joins by itself: the one of the card it repairs, while it goes on. The same as in createCard of the rules. */
function joined(board: Pick<Board, 'cards' | 'archive' | 'timeline'>, fixes: string): string {
  const id = parseFixes(fixes);
  const m = id === null ? undefined : milestoneOf(board, [...board.cards, ...board.archive].find((c) => c.id === id)?.milestone);
  return m !== undefined && goesOn(m) ? m.id : '';
}

/** What a new card repairs was typed. Its milestone follows, until the person has chosen one, or none, by themselves. */
export const milestoneAlong = (form: FormState, board: Pick<Board, 'cards' | 'archive' | 'timeline'>, fixes: string): string =>
  form.milestone === joined(board, form.fixes) ? joined(board, fixes) : form.milestone;

/** What a new card is made of. A repair joins a milestone by itself, so that it is in none has to be said. */
export const cardOf = (form: FormState, blank: FormState, board: Pick<Board, 'cards' | 'archive' | 'timeline'>): CardPatch & Pick<CardFields, 'title'> => ({
  ...patchOf(form, blank),
  title: form.title,
  ...(form.milestone === '' && joined(board, form.fixes) !== '' ? { milestone: null } : {}),
});

/** The criteria that are not what they were, by their numbers. One more or one less moves the numbers, and then it is just the criteria. */
function criteriaNews(was: readonly Criterion[], is: readonly Criterion[]): string {
  if (was.length !== is.length) return fieldName('criteria');
  const n = is.flatMap((c, i) => (JSON.stringify(c) === JSON.stringify(was[i]) ? [] : [i + 1]));
  return n.length === 1 ? t(`Criterion ${n[0]}`, `Критерий ${n[0]}`) : t(`Criteria ${n.slice(0, -1).join(', ')} and ${n.at(-1)}`, `Критерии ${n.slice(0, -1).join(', ')} и ${n.at(-1)}`);
}

/** What is said on a card of the pinned requirements. That an answer has become an old one is told by the stage. */
const saidThere = (card: Card): string => JSON.stringify((card.requirements ?? []).map(({ before_return: _old, ...a }) => a));

/** What a card says now and did not say in `was`, by the names of its fields. What the board writes by itself, such as the time of the last change, is no news. */
export function newsOf(before: Card, now: Card): string[] {
  const [was, is] = [before, now].map((card) => ({ ...card, criteria: card.criteria.map(({ before_return: _old, ...c }) => c) })) as [Card, Card];
  const keys = changed(formOf(was), formOf(is));
  // Away and back again: the stage is the one it was, and yet the work was handed over once more.
  if (!keys.includes('stage') && is.history.length !== was.history.length) keys.push('stage');
  const names = keys.map((key) => (key === 'criteria' ? criteriaNews(was.criteria, is.criteria) : fieldName(key)));
  if (saidThere(was) !== saidThere(is)) names.push(t('What was accepted before', 'Принятое раньше'));
  const decided = (card: Card): string => JSON.stringify(ownDecisionsOf(card).map((x) => x.list));
  if (decided(was) !== decided(is)) names.push(t('What the agent decided by itself', 'Что агент решил сам'));
  return JSON.stringify(was.questions ?? []) === JSON.stringify(is.questions ?? []) ? names : [...names, t('Question of an agent', 'Вопрос агента')];
}

/** A field by the name it has in the form. */
export const fieldName = (key: FormKey): string =>
  ({
    title: t('Title', 'Название'),
    track: t('Task size', 'Размер задачи'),
    data_class: t('Data class', 'Класс данных'),
    criteria: t('Acceptance criteria', 'Критерии приёмки'),
    ok_owner: t('Who accepts', 'Кто принимает'),
    date: t('Date', 'Дата'),
    stage: t('Stage', 'Стадия'),
    state: t('State', 'Состояние'),
    next: t('Next', 'Что дальше'),
    section: t('Section', 'Раздел'),
    milestone: t('Milestone', 'Контрольная точка'),
    fixes: t('Fixes', 'Что исправляет'),
    pulls: 'Pull request',
    estimate: t('Estimated spend', 'Оценка расхода'),
    record: t('Description', 'Описание'),
  })[key];
