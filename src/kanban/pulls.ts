// Words for who works on a card and for its pull requests, the same on the tile and in the window.
import type { Held, PullRef, PullsReport } from '../api/client';
import { agentTitle } from '../domain/agents';
import { t } from '../i18n';

/** "5 min", "1 h 20 min" since an ISO time. */
export function ago(iso: string): string {
  const n = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  const h = Math.floor(n / 60);
  if (n === 0) return t('just now', 'только что');
  return h === 0 ? t(`${n} min ago`, `${n} мин назад`) : t(`${h} h ${n % 60} min ago`, `${h} ч ${n % 60} мин назад`);
}

/** What can be accepted along with a card: its pull requests that are not closed, with the commit each of them has now. Nothing where commits are not known. */
const codeIn = (pulls: readonly PullRef[] | undefined) => (pulls ?? []).flatMap((p) => (p.sha === undefined || p.state === 'closed' ? [] : [{ p, code: p.base === undefined ? p.sha : `${p.sha}>${p.base}` }]));
export function seenCode(pulls: readonly PullRef[] | undefined): Record<string, string> | undefined {
  const known = codeIn(pulls);
  return known.length === 0 ? undefined : Object.fromEntries(known.map(({ p, code }) => [String(p.number), code]));
}
/** Pull requests with other code than the person has seen. */
export const newsIn = (pulls: readonly PullRef[] | undefined, seen: Readonly<Record<string, string>>): PullRef[] => codeIn(pulls).filter(({ p, code }) => seen[p.number] !== code).map(({ p }) => p);

/** The code of every open card as the person has seen it: by the card, and there by the number of the pull request. */
export type Looked = Readonly<Record<string, Readonly<Record<string, string>>>>;
/** Of a card that has just been opened it is what there is now. A closed one is forgotten, and one that stays open is not looked at anew. */
export function lookedAt(was: Looked, open: readonly string[], pulls: PullsReport | null): Looked {
  const now = pulls === null ? open.filter((id) => id in was) : open;
  if (now.length === Object.keys(was).length && now.every((id) => id in was)) return was;
  return Object.fromEntries(now.map((id) => [id, was[id] ?? seenCode(pulls?.cards[id]) ?? {}]));
}
export const holderName = (h: Held): string => (h.by === null ? t('an agent', 'агент') : agentTitle(h.by));

const states = (): Record<PullRef['state'], string> => ({
  open: t('open', 'открыт'),
  draft: t('draft', 'черновик'),
  merged: t('merged', 'слит'),
  closed: t('closed without merging', 'закрыт без слияния'),
  unknown: t('state not known', 'состояние неизвестно'),
});

/** It can still get new code and be merged. */
export const isLive = (p: Pick<PullRef, 'state'>): boolean => p.state === 'open' || p.state === 'draft';

export const checksWords = (p: Pick<PullRef, 'checks'>): string | null =>
  p.checks === null ? null : { ok: t('checks passed', 'проверки прошли'), failed: t('checks failed', 'проверки упали'), running: t('checks are running', 'проверки идут') }[p.checks];

/** "open · checks failed · changes requested". Checks of a merged one are history and are left out. Code that nobody accepted is not. */
export function pullWords(p: PullRef): string {
  const live = isLive(p);
  const checks = live ? checksWords(p) : null;
  const review = !live || p.review === null ? null : { approved: t('approved', 'одобрен'), changes: t('changes requested', 'просят правки') }[p.review];
  const changed = p.changed ? t('the code has changed after it was accepted', 'код изменился после приёмки') : null;
  const aside = p.base === undefined ? null : t(`into ${p.base}, not the main branch`, `в ветку ${p.base}, не в главную`);
  return [states()[p.state], aside, changed, checks, review].filter((x) => x !== null).join(' · ');
}

/** Something here needs a person's eye: accepting the card now would be too early. */
export const pullTrouble = (p: PullRef): boolean => p.changed === true || p.state === 'closed' || (isLive(p) && (p.checks === 'failed' || p.review === 'changes'));
