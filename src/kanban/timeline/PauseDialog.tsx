// The project stands still, and goes on. With a pause the dates that are ahead can move by its length: at once when its last day is known, and otherwise
// when the project goes on.
import { useMemo, useState } from 'react';
import { CtbButton, CtbTextField } from '../../design-system';
import type { Pause } from '../../domain/board';
import { daysTo } from '../../domain/timeline';
import type { Move } from '../../domain/timeline';
import { t } from '../../i18n';
import { CommandDialog } from './CommandDialog';
import type { Command } from './CommandDialog';
import { DayField } from './DayFields';
import { NO_PICKS, daysStood, howMany, isWhole, pauseDays, pauseOf, plannedPauses, refusalOf, resumeOf, rowsOfPause, rowsOfResume, tickedOf, wordsOf } from './dialogs';
import type { Picks } from './dialogs';
import { MovesFields, useDraft } from './MovesFields';
import { dayLong, daysWords } from './words';
import styles from './dialogs.module.css';

interface PauseDialogProps {
  readonly command: Command;
  readonly onDraft: ((moves: readonly Move[] | null) => void) | undefined;
}

function stoodWords(pause: Pause, today: string): string {
  const [stood, since] = [daysStood(pause, today), dayLong(pause.from, today)];
  if (stood === 0) return t(`Paused since today: ${pause.reason}`, `На паузе с сегодняшнего дня: ${pause.reason}`);
  return t(`Paused for ${daysWords(stood)}, since ${since}: ${pause.reason}`, `На паузе ${daysWords(stood)}, с ${since}: ${pause.reason}`);
}
const plannedWords = (p: Pause, today: string) => t(`Pause ${pauseDays(p, today)}: ${p.reason}`, `Пауза ${pauseDays(p, today)}: ${p.reason}`);
const moveThem = () => t('Move the milestones', 'Сдвинуть точки');
/** What the button does, and how many dates move with it. */
const andMove = (what: string, n: number) => (n === 0 ? what : t(`${what} and move ${howMany(n)}`, `${what} и сдвинуть ${howMany(n)}`));

export function PauseDialog({ command, onDraft }: PauseDialogProps) {
  const { board, now, send, on } = command;
  const today = now.slice(0, 10);
  const [reason, setReason] = useState('');
  const [from, setFrom] = useState(today);
  /** Empty: nobody knows. */
  const [to, setTo] = useState('');
  const [picks, setPicks] = useState<Picks>(NO_PICKS);
  /** The first day of a pause that is taken back. The pause itself may have become another one meanwhile. */
  const [unwanted, setUnwanted] = useState<string | null>(null);

  const isTyped = isWhole(from) && (to === '' || isWhole(to));
  const rows = useMemo(() => (isTyped ? rowsOfPause(board, from, to, now) : []), [board, from, to, now, isTyped]);
  const moves = useMemo(() => tickedOf(rows, picks), [rows, picks]);
  useDraft(moves, onDraft);
  const change = pauseOf(reason, from, to, moves, today);
  const refusal = isTyped ? refusalOf(board, change, now) : null;
  const planned = plannedPauses(board, today);
  const taken = planned.find((p) => p.from === unwanted);
  if (taken) return <ResumeDialog command={command} onDraft={onDraft} pause={taken} />;
  return (
    <CommandDialog
      command={command}
      name="pause"
      title={t('Pause the project', 'Пауза проекта')}
      button={andMove(t('Pause', 'Поставить на паузу'), moves.length)}
      isReady={isTyped && refusal === null}
      says={wordsOf(refusal)}
      first="field"
      onSend={() => send(change)}
    >
      {planned.map((p) => (
        <div key={p.from} className={styles.planned}>
          <span>{plannedWords(p, today)}</span>
          <CtbButton variant="quiet" size="sm" onPress={() => setUnwanted(p.from)}>
            {t('Remove', 'Убрать')}
          </CtbButton>
        </div>
      ))}
      <CtbTextField label={t('Why', 'Почему')} value={reason} onChange={on(setReason)} />
      <div className={styles.days}>
        <DayField label={t('First day', 'С какого дня')} value={from} onChange={on(setFrom)} />
        <DayField label={t('Last day', 'По какой день')} value={to} onChange={on(setTo)} description={to === '' ? t('Until we go on', 'Пока не продолжим') : isTyped && to >= from ? daysWords(daysTo(from, to) + 1) : undefined} />
      </div>
      <p className={styles.note}>{t('Agents start no new cards. What is in Build they may finish and hand over.', 'Агенты не начнут новых карточек. То, что уже в Build, они могут доделать и сдать.')}</p>
      <MovesFields title={moveThem()} rows={rows} picks={picks} onPick={on(setPicks)} today={today} />
    </CommandDialog>
  );
}

/** The pause that lasts ends today. One that has not begun yet is taken back, and was never there. */
export function ResumeDialog({ command, onDraft, pause }: PauseDialogProps & { readonly pause: Pause }) {
  const { board, now, send, on } = command;
  const today = now.slice(0, 10);
  const [picks, setPicks] = useState<Picks>(NO_PICKS);
  const rows = useMemo(() => rowsOfResume(board, pause, now), [board, pause, now]);
  const moves = useMemo(() => tickedOf(rows, picks), [rows, picks]);
  useDraft(moves, onDraft);
  const planned = pause.from > today;
  return (
    <CommandDialog
      command={command}
      name="resume"
      title={planned ? t('Remove the pause', 'Убрать паузу') : t('Resume the project', 'Продолжить проект')}
      button={andMove(planned ? t('Remove', 'Убрать') : t('Resume', 'Продолжить'), moves.length)}
      isReady
      first="send"
      onSend={() => send(resumeOf(pause, moves, today))}
    >
      <p className={styles.text}>{planned ? plannedWords(pause, today) : stoodWords(pause, today)}</p>
      <MovesFields title={moveThem()} rows={rows} picks={picks} onPick={on(setPicks)} today={today} />
    </CommandDialog>
  );
}
