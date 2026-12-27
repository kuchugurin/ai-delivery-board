// A day of the timeline in a field. For the rest of the code a day is text, and empty until there is one. While its year is typed it is a day of the
// year 2, 20 and 202: that is given back to the field as it is, or the field would forget the day and the month (isWhole in dialogs.ts).
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseDate } from '@internationalized/date';
import { CtbDatePicker } from '../../design-system';
import { t } from '../../i18n';
import { isWhole } from './dialogs';
import { insteadWords } from './words';
import styles from './dialogs.module.css';

/** What is typed is no day: a part is missing, or it is 31 February. It is not whole, so nothing is sent with it. */
const NO_DAY = '0000-00-00';

interface DayFieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (day: string) => void;
  /** Why this day will not do. */
  readonly trouble?: string | null;
  /** What the day means, or what no day means. */
  readonly description?: string;
}

/** The first years too: on the way to 2027 it is the year 2. */
const isDay = (day: string): boolean => {
  try {
    return parseDate(day) !== null;
  } catch {
    return false;
  }
};

/** The year, the month and the day as they stand in the field; empty where there is only a hint of the format. */
const partsIn = (field: HTMLElement): string[] => ['year', 'month', 'day'].map((part) => field.querySelector(`[data-type="${part}"]:not([data-placeholder])`)?.textContent ?? '');
/** The focus is in one of the three parts. From one to the next it goes by itself, and that is not leaving the field. */
const isTyping = (field: HTMLElement): boolean => field.querySelector('[data-type]:focus') !== null;

/**
 * The picker keeps to itself what is no day until it is left, and then takes the nearest one there is. Until then the last day would be sent, while
 * the field shows another one. So the field is looked at after every key, and a day that nobody has typed is named. Of a year that is written short,
 * "27", it makes the year 27; whoever has left the field meant 2027. But not when it was typed as "027": that is what is left of 512027, 5 January, when
 * its 12 was taken for December.
 */
export function DayField({ label, value, onChange, trouble = null, description }: DayFieldProps) {
  const field = useRef<HTMLDivElement>(null);
  const [given, setGiven] = useState(value);
  /** What was typed and is no day: "2027-02-31". */
  const [none, setNone] = useState<string | null>(null);
  /** It was left with a part missing. */
  const [isCut, setCut] = useState(false);
  /** What the year was begun with, since the focus came to it. */
  const begun = useRef('');
  useEffect(() => {
    const el = field.current;
    // The browser's own event: React makes one of others, which do not come here.
    const onInput = (e: InputEvent) => {
      if ((e.target as HTMLElement).dataset.type === 'year') begun.current ||= e.data ?? '';
    };
    el?.addEventListener('beforeinput', onInput, true);
    return () => el?.removeEventListener('beforeinput', onInput, true);
  }, []);
  const [instead, setInstead] = useState<{ readonly none: string; readonly day: string } | null>(null);
  if (value !== NO_DAY && value !== given) setGiven(value);
  // The same object for the same day: with a new one the picker throws away what is half typed.
  const day = useMemo(() => (given === '' ? null : parseDate(given)), [given]);

  /** `isDone`: the key was Enter, which says as much as leaving the field. */
  const look = (isDone = false) => {
    if (field.current === null) return;
    const [year = '', month = '', date = ''] = partsIn(field.current);
    const isLeft = isDone || !isTyping(field.current);
    const isShort = isLeft && year.length === 2 && !begun.current.startsWith('0');
    const typed = `${(isShort ? `20${year}` : year).padStart(4, '0')}-${month.padStart(2, '0')}-${date.padStart(2, '0')}`;
    const [isEmpty, isFull] = [year + month + date === '', year !== '' && month !== '' && date !== ''];
    setCut(isLeft && !isEmpty && !(isFull && isWhole(typed)));
    if (!isFull || !isDay(typed)) {
      setNone(isFull && isWhole(typed) ? typed : null);
      // What was begun and wiped away again is not an answer that is missing: the field is as empty as it was.
      return isEmpty ? value === NO_DAY && onChange('') : onChange(NO_DAY);
    }
    if (none !== null && isLeft) setInstead({ none, day: typed });
    setNone(null);
    if (!isWhole(value) && value !== typed) onChange(typed);
  };

  const says = none !== null ? t('There is no such day', 'Такого дня нет') : isCut ? t('The date is not complete', 'Дата не дописана') : value === NO_DAY ? null : trouble;
  const words = [value === instead?.day ? insteadWords(instead.none, instead.day) : undefined, description].filter((x) => x !== undefined).join(' · ');
  return (
    <div
      ref={field}
      className={styles.typed}
      onFocus={(e) => {
        if (e.target.dataset.type === 'year') begun.current = '';
      }}
      onKeyUp={(e) => look(e.key === 'Enter')}
      onBlur={() => requestAnimationFrame(() => look())}
    >
      <CtbDatePicker
        className={styles.day}
        label={label}
        value={day}
        onChange={(v) => {
          setInstead(null);
          setCut(false);
          onChange(v === null ? '' : v.toString());
        }}
        isInvalid={says !== null}
        errorMessage={says ?? undefined}
        description={words || undefined}
      />
    </div>
  );
}
