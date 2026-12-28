// What has just moved, at the bottom of the page: from which day to which, what went along, why. It does not stand in the way: the plan can be moved on without a press here, unless the date is
// one somebody counts on. That one waits for its cause.
import { useEffect, useRef, useState } from 'react';
import { CtbButton, CtbCheckbox } from '../../design-system';
import { t } from '../../i18n';
import { isTicked } from './dialogs';
import type { Bar } from './useTrial';
import { WhyFields } from './WhyFields';
import { dayLong, dayShort, shiftWords } from './words';
import styles from './dialogs.module.css';

export function TimelineBar({ bar, today }: { readonly bar: Bar; readonly today: string }) {
  const { own, rows, picks, title, asks, isReady, says, why } = bar;
  const [wants, setWants] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const isAsked = asks || wants || why.cause !== null;
  // The person is asked, so the keyboard is there. What was only moved leaves it where it is.
  useEffect(() => {
    if (asks || wants) root.current?.querySelector<HTMLElement>('input[type="radio"]')?.focus({ preventScroll: true });
  }, [asks, wants]);
  return (
    <div
      ref={root}
      role="region"
      aria-label={t('What has moved', 'Что сдвинулось')}
      className={styles.bar}
      data-timeline-bar=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (bar.isWritten) bar.finish();
        else bar.giveBack();
      }}
    >
      <div className={styles.barLine}>
        <strong>{`${title}: ${dayLong(own.from, today)} → ${dayLong(own.to, today)}`}</strong>
        <span className={styles.quiet}>{shiftWords(own.from, own.to)}</span>
        {rows.map((r) => (
          <CtbCheckbox key={r.id} isSelected={isTicked(r, picks)} onChange={(on) => bar.pick(r, on)}>
            <span>
              {`${r.title} → ${dayShort(r.to, today)}`}
              {r.pinned ? <span className={styles.quiet}>{`, ${t('pinned', 'закреплена')}`}</span> : null}
            </span>
          </CtbCheckbox>
        ))}
      </div>
      {isAsked ? <WhyFields why={why} onChange={bar.say} today={today} /> : null}
      <div className={styles.barLine}>
        {isAsked ? null : (
          <CtbButton variant="quiet" size="sm" data-timeline-cause="" onPress={() => setWants(true)}>
            {t('+ Cause', '+ Причина')}
          </CtbButton>
        )}
        <CtbButton variant="secondary" size="sm" data-timeline-back="" onPress={bar.giveBack}>
          {t('Take back', 'Вернуть')}
        </CtbButton>
        <CtbButton variant="primary" size="sm" data-timeline-done="" isDisabled={!isReady} onPress={bar.finish}>
          {t('Done', 'Готово')}
        </CtbButton>
        {says !== null ? (
          <span role="alert" className={styles.trouble}>
            {says}
          </span>
        ) : asks && !isReady ? (
          <span className={styles.quiet}>{t('Somebody counts on this date: say why it moves', 'На эту дату рассчитывают: назовите причину')}</span>
        ) : null}
      </div>
    </div>
  );
}
