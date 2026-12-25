// The switch of time over the sheets of costs: one for all of them, so that a person goes from sheet to sheet and stays in the same time. The rules are
// in domain/period.ts.
import { CtbRadioGroup } from '../design-system';
import { PERIODS } from '../domain/period';
import type { Asked, Period, Span } from '../domain/period';
import type { Between } from '../domain/insights';
import { t } from '../i18n';
import styles from './Economics.module.css';

const TITLE: Readonly<Record<Asked, () => string>> = {
  7: () => t('7 days', '7 дней'),
  30: () => t('30 days', '30 дней'),
  month: () => t('Month', 'Месяц'),
  quarter: () => t('Quarter', 'Квартал'),
  half: () => t('Half a year', 'Полгода'),
  year: () => t('Year', 'Год'),
  0: () => t('All the time', 'Всё время'),
};
const AGO: Readonly<Record<Asked, () => string>> = {
  7: () => t('a week ago', 'неделю назад'),
  30: () => t('a month ago', 'месяц назад'),
  month: () => t('on the same days of the month before', 'за те же дни прошлого месяца'),
  quarter: () => t('on the same days of the quarter before', 'за те же дни прошлого квартала'),
  half: () => t('on the same days of the half before', 'за те же дни прошлого полугодия'),
  year: () => t('on the same days of the year before', 'за те же дни прошлого года'),
  0: () => '',
};
export const periodTitle = (asked: Asked): string => TITLE[asked]();
/** What the time is compared with, said after a number: "12% more than ...". */
export const agoWord = (asked: Asked): string => AGO[asked]();

/** What was kept from the time when these were counted by days. */
const ONCE: Readonly<Record<string, Asked>> = { 90: 'quarter', 365: 'year', null: '0' };
export const askedFrom = (word: string | null): Asked | null => PERIODS.find((x) => x === word) ?? ONCE[word ?? ''] ?? null;
/** The same for the sums of all the projects. */
export const daysOf = (asked: Asked): number | Span | null => (asked === '0' ? null : asked === '7' || asked === '30' ? Number(asked) : asked);

/** The time a sheet is about. Where it may be `null`, that is all the time: then nothing is left out. */
export interface Looked extends Period {
  readonly id: Asked;
  /** The time to compare with, if there was work in it. */
  readonly was: Between | null;
}

export const PeriodPicker = ({ value, onChange }: { readonly value: Asked; readonly onChange: (asked: Asked) => void }) => (
  <span className={styles.times}>
    <CtbRadioGroup
      label={t('For what time', 'За какое время')}
      labelHidden
      variant="segmented"
      orientation="horizontal"
      items={PERIODS.map((x) => ({ value: x, label: x === '0' ? t('All', 'Всё') : x === 'half' ? t('Half', 'Полгода') : periodTitle(x) }))}
      value={value}
      onChange={(x) => onChange(askedFrom(x) ?? '0')}
    />
  </span>
);
