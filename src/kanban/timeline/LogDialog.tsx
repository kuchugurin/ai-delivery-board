// How the date of a milestone moved, the last move first. Everything that was said about it is here, what is written for our own too.
import { CtbDialog } from '../../design-system';
import { milestoneOf } from '../../domain/board';
import type { Board, Milestone } from '../../domain/board';
import { t } from '../../i18n';
import { dayLong, localDay, shiftWords, whyWords } from './words';
import styles from './dialogs.module.css';

export function LogDialog({ board, milestone: m, today, onClose }: { readonly board: Board; readonly milestone: Milestone; readonly today: string; readonly onClose: () => void }) {
  return (
    <CtbDialog isOpen title={t(`How "${m.title}" moved`, `Как двигали "${m.title}"`)} onOpenChange={(open) => (open ? undefined : onClose())}>
      <ol className={styles.log} data-timeline-log="">
        {[...m.shifts].reverse().map((s, i) => {
          const [along, why] = [milestoneOf(board, s.with), whyWords(s, today)];
          return (
            <li key={`${s.at}:${i}`}>
              <strong>{`${dayLong(s.from, today)} → ${dayLong(s.to, today)}`}</strong>
              <span className={styles.quiet}>{shiftWords(s.from, s.to)}</span>
              <p>{why === '' ? t('No cause was named', 'Причину не назвали') : why}</p>
              <p className={styles.quiet}>
                {along ? `${t(`along with "${along.title}"`, `вместе с точкой "${along.title}"`)}, ` : ''}
                {t(`written on ${dayLong(localDay(s.at), today)}`, `записано ${dayLong(localDay(s.at), today)}`)}
                {s.by ? `, ${s.by}` : ''}
              </p>
            </li>
          );
        })}
      </ol>
    </CtbDialog>
  );
}
