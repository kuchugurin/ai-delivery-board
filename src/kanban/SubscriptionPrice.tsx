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

interface SubscriptionPriceProps {
  readonly title: string;
  /** Whose subscriptions these are. */
  readonly about: string;
  /** Dollars a month as it is now; `null`: it was never written down. */
  readonly month: number | null;
  readonly past: ReadonlyArray<{ readonly since: string; readonly month: number }>;
  readonly today: string;
  /** `since`: `null` when the day was left alone. It throws an `Error` with a sentence for the person. */
  readonly onSave: (month: number, since: string | null) => Promise<void>;
  readonly onClose: () => void;
}
export function SubscriptionPrice({ title, about, month: now, past, today, onSave, onClose }: SubscriptionPriceProps) {
  const [value, setValue] = useState(now === null ? '' : String(now));
  const [since, setSince] = useState('');
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const month = value.trim() === '' ? NaN : Number(value.replace(/[\s$]/g, '').replace(',', '.'));
  const save = async () => {
    setBusy(true);
    setTrouble(null);
    try {
      await onSave(month, since === '' ? null : since);
    } catch (e) {
      setTrouble((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <CtbDialog
      isOpen
      title={t(`Subscription: ${title}`, `Подписка: ${title}`)}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <CtbButton variant="primary" isDisabled={!(month >= 0 && month <= 1e6)} isLoading={busy} onPress={() => void save()}>
          {t('Save', 'Сохранить')}
        </CtbButton>
      }
    >
      <div className={styles.form} data-fee="">
        <p>{about}</p>
        <CtbTextField label={t('Dollars a month', 'Долларов в месяц')} value={value} onChange={setValue} />
        <Since value={since} onChange={setSince} today={today} first={past.length === 0} />
        <Past lines={past.map((x) => ({ since: x.since, text: x.month === 0 ? t('no subscription', 'подписки нет') : t(`${formatUsdShort(x.month)} a month`, `${formatUsdShort(x.month)} в месяц`) }))} />
        {trouble ? <p role="alert" data-trouble="">{trouble}</p> : null}
      </div>
    </CtbDialog>
  );
}
