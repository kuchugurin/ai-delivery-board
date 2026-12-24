// What a subscription costs, and since when. A price is a line with the day it begins on: the days before it keep theirs. The same window on this
// computer and on a server.
import { parseDate } from '@internationalized/date';
import { useState } from 'react';
import { CtbButton, CtbDatePicker, CtbDialog, CtbTextField } from '../design-system';
import { formatUsdShort } from '../domain/economics';
import { locale, t } from '../i18n';
import styles from './SubscriptionPrice.module.css';

const dayName = (day: string): string => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${day}T00:00:00Z`));

/** Left alone it is today, or always where there was no price yet: nobody has to think about it. `value`: '' is left alone. */
export function Since({ value, onChange, today, first }: { readonly value: string; readonly onChange: (day: string) => void; readonly today: string; readonly first: boolean }) {
  return (
    <CtbDatePicker
      label={t('Counts from', 'Действует с')}
      value={value !== '' ? parseDate(value) : first ? null : parseDate(today)}
      onChange={(x) => onChange(x?.toString() ?? '')}
      description={first ? t('There was no price yet, so without a day it counts for all the past.', 'Цены ещё не было, поэтому без даты она посчитает и всё прошлое.') : t('The days before it keep their price.', 'Дни до неё сохранят свою цену.')}
    />
  );
}

/** What the price was, the last one first. */
export function Past({ lines }: { readonly lines: ReadonlyArray<{ readonly since: string; readonly text: string }> }) {
  if (lines.length === 0) return null;
  return (
    <ul className={styles.past} aria-label={t('Prices so far', 'Какой была цена')} data-past="">
      {lines.map((x) => (
        <li key={x.since}>
          <span>{x.since === '' ? t('From the beginning', 'С самого начала') : t(`Since ${dayName(x.since)}`, `С ${dayName(x.since)}`)}</span>
          <b>{x.text}</b>
        </li>
      ))}
    </ul>
  );
}

/** A program that is paid by subscription. `month`: dollars as it is now; `null`: it was never written down. */
export interface Subscribed {
  readonly id: string;
  readonly title: string;
  readonly month: number | null;
  readonly past: ReadonlyArray<{ readonly since: string; readonly month: number }>;
}
interface SubscriptionPricesProps {
  readonly programs: readonly Subscribed[];
  /** Whose subscriptions these are. */
  readonly about: string;
  readonly today: string;
  /** Once for every program whose price was changed. `since`: `null` when the day was left alone. It throws an `Error` with a sentence for the person. */
  readonly onSave: (program: string, month: number, since: string | null) => Promise<void>;
  /** Everything is written down, or the window was closed. */
  readonly onClose: () => void;
}
const numberIn = (text: string): number => (text.trim() === '' ? NaN : Number(text.replace(/[\s$]/g, '').replace(',', '.')));
const isPrice = (n: number): boolean => n >= 0 && n <= 1e6;
/** The prices of all the subscriptions in one window. */
export function SubscriptionPrices({ programs, about, today, onSave, onClose }: SubscriptionPricesProps) {
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [since, setSince] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const textOf = (p: Subscribed): string => typed[p.id] ?? (p.month === null ? '' : String(p.month));
  const touched = programs.filter((p) => typed[p.id] !== undefined && textOf(p).trim() !== '');
  const changed = touched.filter((p) => numberIn(textOf(p)) !== p.month || since !== '');
  const save = async () => {
    setBusy(true);
    setTrouble(null);
    try {
      for (const p of changed) await onSave(p.id, numberIn(textOf(p)), since === '' ? null : since);
      onClose();
    } catch (e) {
      setTrouble((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <CtbDialog
      isOpen
      title={t('What the subscriptions cost', 'Сколько стоят подписки')}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <CtbButton variant="primary" isDisabled={changed.length === 0 || !changed.every((p) => isPrice(numberIn(textOf(p))))} isLoading={busy} onPress={() => void save()}>
          {t('Save', 'Сохранить')}
        </CtbButton>
      }
    >
      <div className={styles.form} data-fee="">
        <p>{about}</p>
        {programs.map((p) => (
          <div key={p.id} className={styles.program}>
            <CtbTextField label={t(`${p.title}, dollars a month`, `${p.title}, долларов в месяц`)} value={textOf(p)} onChange={(x) => setTyped((had) => ({ ...had, [p.id]: x }))} />
            {p.past.length > 1 || (p.past[0]?.since ?? '') !== '' ? (
              <Past lines={p.past.map((x) => ({ since: x.since, text: x.month === 0 ? t('no subscription', 'подписки нет') : t(`${formatUsdShort(x.month)} a month`, `${formatUsdShort(x.month)} в месяц`) }))} />
            ) : null}
          </div>
        ))}
        <Since value={since} onChange={setSince} today={today} first={(touched.length > 0 ? touched : programs).every((p) => p.past.length === 0)} />
        {trouble ? <p role="alert" data-trouble="">{trouble}</p> : null}
      </div>
    </CtbDialog>
  );
}
