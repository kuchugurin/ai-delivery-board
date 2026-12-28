// What the tiles of the costs have in common: the day that is read, the badges and their paints, and the way columns are read.
import { createContext } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { CtbIcon } from '../design-system';
import type { CtbIconName } from '../design-system';
import type { Fate } from '../domain/insights';
import { t } from '../i18n';
import styles from './CostsTiles.module.css';

/** Which column is read. Tiles of one time read the same day together: that is what the context is for. */
export interface Reading {
  readonly at: number | null;
  readonly setAt: (at: number | null) => void;
  readonly nameOf: (at: number) => string;
}
export const Read = createContext<Reading>({ at: null, setAt: () => undefined, nameOf: () => '' });

export const Badge = ({ icon, letter, paint, round }: { readonly icon?: CtbIconName; readonly letter?: string; readonly paint: string; /** A person. */ readonly round?: boolean }) => (
  <span className={styles.badge} data-round={round ? '' : undefined} style={{ '--paint': paint } as CSSProperties} aria-hidden>
    {icon ? <CtbIcon name={icon} size="sm" /> : letter}
  </span>
);
/** White on it is read in both themes. */
export const QUIET_PAINT = '#6d757b';
export const paintOf = (mark: number | null): string => (mark === null ? QUIET_PAINT : `color-mix(in oklab, var(--semantic-color-mark-${mark}) 86%, black)`);
/** The same mark on a chart, where nothing is written on it: as on the cards of the board. */
export const toneOf = (mark: number | null): string => (mark === null ? QUIET_PAINT : `var(--semantic-color-mark-${mark})`);
/** The result has the accent, what waits for a person the colour of attention, what gave no result is grey: as on the board. */
export const FATE: Readonly<Record<Fate, { readonly title: () => string; readonly icon: CtbIconName; readonly paint: string }>> = {
  accepted: { title: () => t('Accepted', 'Принято'), icon: 'check', paint: 'var(--semantic-color-mark-1)' },
  waiting: { title: () => t('Waits for acceptance', 'Ждёт приёмки'), icon: 'eye', paint: paintOf(4) },
  open: { title: () => t('In progress', 'В работе'), icon: 'edit', paint: 'color-mix(in oklab, var(--semantic-color-mark-1) 62%, var(--semantic-color-surface))' },
  outside: { title: () => t('Outside cards', 'Мимо карточек'), icon: 'unlink', paint: QUIET_PAINT },
  dropped: { title: () => t('Thrown away', 'Выброшено'), icon: 'delete', paint: `color-mix(in oklab, ${QUIET_PAINT} 62%, var(--semantic-color-surface))` },
};
export const FateBadge = ({ fate }: { readonly fate: Fate }) => <Badge icon={FATE[fate].icon} paint={FATE[fate].paint} />;

export const percent = (part: number, of: number): string => (of <= 0 || part <= 0 ? '' : part / of < 0.01 ? '<1%' : `${Math.round((part / of) * 100)}%`);

/** Columns are read with a pointer, a finger or the arrows. `inWords`: what they say, where it is not on the page in another way. */
export function columnReader(count: number, at: number | null, onAt: (at: number | null) => void, inWords?: string) {
  const last = count - 1;
  const near = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (last >= 0) onAt(Math.min(last, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * count))));
  };
  const arrows = (e: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move === undefined || last < 0) return;
    e.preventDefault();
    e.stopPropagation();
    onAt(Math.min(last, Math.max(0, (at ?? (move > 0 ? -1 : last + 1)) + move)));
  };
  return {
    onPointerMove: near,
    onPointerDown: near,
    onPointerLeave: () => onAt(null),
    ...(inWords ? { role: 'img', 'aria-label': inWords, tabIndex: 0, onKeyDown: arrows, onBlur: () => onAt(null) } : { 'aria-hidden': true }),
  };
}
