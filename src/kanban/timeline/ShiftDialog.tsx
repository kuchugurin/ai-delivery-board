// Another date for a milestone. The later ones are proposed to go along; a date somebody counts on moves only with a cause, so only then it is asked.
import { useMemo, useState } from 'react';
import { CtbRadioGroup, CtbTextField } from '../../design-system';
import { CAUSES } from '../../domain/board';
import type { Milestone } from '../../domain/board';
import { forecastsOf } from '../../domain/outlook';
import { partsOf } from '../../domain/timeline';
import type { Move } from '../../domain/timeline';
import { t } from '../../i18n';
import { CommandDialog } from './CommandDialog';
import type { Command } from './CommandDialog';
import { DayField } from './DayFields';
import { NO_PICKS, asksCause, dayTrouble, howMany, isWhole, movesOfShift, refusalOf, rowsOfShift, shiftOf, tickedOf, withMoves, wordsOf } from './dialogs';
import type { Picks } from './dialogs';
import { MovesFields, useDraft } from './MovesFields';
import { forecastWords, shiftWords } from './words';
import styles from './dialogs.module.css';

interface ShiftDialogProps {
  readonly command: Command;
  readonly milestone: Milestone;
  /** The day it was put on by hand. */
  readonly to: string | undefined;
  readonly onDraft: ((moves: readonly Move[] | null) => void) | undefined;
}

export function ShiftDialog({ command, milestone: m, to: put, onDraft }: ShiftDialogProps) {
  const { board, now, on, send } = command;
  const today = now.slice(0, 10);
  const [typed, setTyped] = useState(put ?? m.due);
  /** The last whole day that will do: the rest of the window speaks of it, and does not jump while a year is typed. */
  const [good, setGood] = useState(typed);
  const [picks, setPicks] = useState<Picks>(NO_PICKS);
  const [cause, setCause] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  // The date it has now may be behind already, and nobody has to be told so before they have done anything.
  const troubleOf = (day: string) => (day === m.due ? null : dayTrouble(day, now));
  const choose = (day: string) => {
    setTyped(day);
    if (isWhole(day) && troubleOf(day) === null) setGood(day);
  };
  const trouble = troubleOf(typed);
  /** With a day that will not do nothing moves: on the way to it the field has passed another one, which nobody has chosen. */
  const to = trouble === null ? good : m.due;
  const rows = useMemo(() => rowsOfShift(board, m, to, now), [board, m, to, now]);
  const moves = useMemo(() => movesOfShift(m, to, tickedOf(rows, picks)), [m, to, rows, picks]);
  useDraft(moves, onDraft);
  const forecast = useMemo(() => forecastsOf(withMoves(board, moves), today).get(m.id), [board, moves, today, m.id]);
  const pace = forecastWords(forecast, partsOf(board).get(m.id)?.open.length ?? 0, today);

  const asked = asksCause(board, moves, now);
  const change = shiftOf(moves, asked ? { cause, reason } : null);
  const refusal = refusalOf(board, change, now);
  const n = moves.length;
  return (
    <CommandDialog
      command={command}
      name="shift"
      title={t(`Move "${m.title}"`, `Сдвинуть "${m.title}"`)}
      button={n > 1 ? t(`Move ${howMany(n)}`, `Сдвинуть ${howMany(n)}`) : t('Move', 'Сдвинуть')}
      isReady={typed === to && refusal === null}
      says={wordsOf(refusal)}
      first={put === undefined ? 'day' : asked ? 'choice' : 'send'}
      onSend={() => send(change)}
    >
      <div className={styles.when}>
        <DayField label={t('New date', 'Новая дата')} value={typed} onChange={on(choose)} trouble={trouble} />
        {typed === to ? <span className={styles.beside}>{shiftWords(m.due, to)}</span> : null}
      </div>
      {pace === '' ? null : (
        <p className={styles.note} data-late={forecast?.late || undefined}>
          {pace}
        </p>
      )}
      <MovesFields title={t('Move the later ones too', 'Сдвинуть и следующие')} rows={rows} picks={picks} onPick={on(setPicks)} today={today} />
      {asked ? (
        <div className={styles.why}>
          <CtbRadioGroup
            className={styles.causes}
            label={t('Why', 'Почему')}
            orientation="horizontal"
            items={CAUSES.filter((c) => c.id !== 'pause').map((c) => ({ value: c.id, label: c.title }))}
            value={cause ?? undefined}
            onChange={on(setCause)}
          />
          <CtbTextField label={t('In a few words, if needed', 'Подробнее, если нужно')} labelHidden placeholder={t('In a few words, if needed', 'Подробнее, если нужно')} value={reason} onChange={on(setReason)} />
        </div>
      ) : null}
    </CommandDialog>
  );
}
