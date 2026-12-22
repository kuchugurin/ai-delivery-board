// Words for who works on a card and for its pull requests, the same on the tile and in the window.
import type { Held, PullRef } from '../api/client';
import { t } from '../i18n';

/** "5 min", "1 h 20 min" since an ISO time. */
export function ago(iso: string): string {
  const n = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  const h = Math.floor(n / 60);
  if (n === 0) return t('just now', 'только что');
  return h === 0 ? t(`${n} min ago`, `${n} мин назад`) : t(`${h} h ${n % 60} min ago`, `${h} ч ${n % 60} мин назад`);
}

export const holderName = (h: Held): string => h.by ?? t('an agent', 'агент');

const states = (): Record<PullRef['state'], string> => ({
  open: t('open', 'открыт'),
  draft: t('draft', 'черновик'),
  merged: t('merged', 'слит'),
  closed: t('closed without merging', 'закрыт без слияния'),
  unknown: t('state not known', 'состояние неизвестно'),
});

/** "open · checks failed · changes requested". Checks of a merged one are history and are left out. */
export function pullWords(p: PullRef): string {
  const live = p.state === 'open' || p.state === 'draft';
  const checks = !live || p.checks === null ? null : { ok: t('checks passed', 'проверки прошли'), failed: t('checks failed', 'проверки упали'), running: t('checks are running', 'проверки идут') }[p.checks];
  const review = !live || p.review === null ? null : { approved: t('approved', 'одобрен'), changes: t('changes requested', 'просят правки') }[p.review];
  return [states()[p.state], checks, review].filter((x) => x !== null).join(' · ');
}

/** Something here needs a person's eye: accepting the card now would be too early. */
export const pullTrouble = (p: PullRef): boolean => p.state === 'closed' || ((p.state === 'open' || p.state === 'draft') && (p.checks === 'failed' || p.review === 'changes'));
