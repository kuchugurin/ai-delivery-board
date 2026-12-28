// Why a date moves: one of the causes and a few words. "Something else" says nothing by itself, so what happened and on which day is asked with it.
import { CtbRadioGroup, CtbTextField } from '../../design-system';
import { CAUSES } from '../../domain/board';
import { t } from '../../i18n';
import { DayField } from './DayFields';
import { isOther } from './dialogs';
import type { Why } from './dialogs';
import styles from './dialogs.module.css';

export function WhyFields({ why, onChange, today }: { readonly why: Why; readonly onChange: (why: Why) => void; readonly today: string }) {
  const asks = isOther(why.cause);
  const words = asks ? t('What happened', 'Что случилось') : t('In a few words, if needed', 'Подробнее, если нужно');
  return (
    <div className={styles.why} data-timeline-why="">
      <CtbRadioGroup
        className={styles.causes}
        label={t('Why', 'Почему')}
        orientation="horizontal"
        items={CAUSES.filter((c) => c.id !== 'pause').map((c) => ({ value: c.id, label: c.title }))}
        value={why.cause ?? undefined}
        onChange={(cause) => onChange({ ...why, cause })}
      />
      <div className={styles.said}>
        <CtbTextField label={words} labelHidden={!asks} placeholder={asks ? undefined : words} value={why.reason} onChange={(reason) => onChange({ ...why, reason })} />
        {asks ? <DayField label={t('On what day', 'В какой день')} value={why.day} onChange={(day) => onChange({ ...why, day })} trouble={why.day > today ? t('This day has not come yet', 'Этот день ещё не наступил') : null} /> : null}
      </div>
    </div>
  );
}
