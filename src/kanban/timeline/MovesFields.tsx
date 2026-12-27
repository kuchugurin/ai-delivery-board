// The dates that can move along: a tick for each, where it stands now and where it would stand. The board proposes, the person ticks, and what is
// ticked here is what is sent.
import { useEffect, useRef } from 'react';
import { CtbCheckbox } from '../../design-system';
import type { Move } from '../../domain/timeline';
import { t } from '../../i18n';
import { isTicked, picked } from './dialogs';
import type { Picks, Row } from './dialogs';
import { dayShort } from './words';
import styles from './dialogs.module.css';

interface MovesFieldsProps {
  readonly title: string;
  readonly rows: readonly Row[];
  readonly picks: Picks;
  readonly onPick: (picks: Picks) => void;
  readonly today: string;
}

export function MovesFields({ title, rows, picks, onPick, today }: MovesFieldsProps) {
  if (rows.length === 0) return null;
  const on = rows.filter((r) => isTicked(r, picks)).length;
  const head = (
    <>
      <span className={styles.label}>{title}</span>
      <span className={styles.quiet}>{t('Now', 'Сейчас')}</span>
      <span className={styles.quiet}>{t('Will be', 'Станет')}</span>
    </>
  );
  return (
    <div className={styles.moves} role="group" aria-label={title} data-kanban-timeline-moves="">
      {rows.length === 1 ? (
        <div className={styles.movesHead}>{head}</div>
      ) : (
        <CtbCheckbox className={styles.movesHead} isSelected={on === rows.length} isIndeterminate={on > 0 && on < rows.length} onChange={(all) => onPick(picked(picks, rows, all))}>
          {head}
        </CtbCheckbox>
      )}
      {rows.map((r) => (
        <CtbCheckbox key={r.id} className={styles.move} isSelected={isTicked(r, picks)} onChange={(is) => onPick(picked(picks, [r], is))}>
          <span className={styles.name}>
            {r.title}
            {r.pinned ? <span className={styles.quiet}> {t('pinned', 'закреплена')}</span> : null}
          </span>
          <span className={styles.quiet}>{dayShort(r.from, today)}</span>
          <span>{dayShort(r.to, today)}</span>
        </CtbCheckbox>
      ))}
    </div>
  );
}

/** Shows on the scale behind the window what is chosen in it, until it is closed. */
export function useDraft(moves: readonly Move[], onDraft: ((moves: readonly Move[] | null) => void) | undefined): void {
  const tell = useRef(onDraft);
  tell.current = onDraft;
  useEffect(() => {
    tell.current?.(moves.length > 0 ? moves : null);
  }, [moves]);
  useEffect(() => () => tell.current?.(null), []);
}
