// A milestone: what will be ready, by what day, and which cards it consists of. The same window sets a new one and changes one that is there; its date
// then has a window of its own, because others may have to move with it.
import { useMemo, useState } from 'react';
import { CtbSwitch, CtbTextField } from '../../design-system';
import { goesOn } from '../../domain/board';
import type { Milestone } from '../../domain/board';
import { t } from '../../i18n';
import { CardsFields } from './CardsFields';
import { CommandDialog } from './CommandDialog';
import type { Command } from './CommandDialog';
import { DayField } from './DayFields';
import { addOf, cardsIn, dayTrouble, editOf, isWhole, refusalOf, tickedAnew, wordsOf } from './dialogs';
import { dayLong } from './words';
import styles from './dialogs.module.css';

interface MilestoneDialogProps {
  readonly command: Command;
  /** `null`: a new one. */
  readonly milestone: Milestone | null;
  /** What is known about a new one: its day, its cards. */
  readonly due?: string;
  readonly cards?: readonly string[];
}

const NONE: ReadonlySet<string> = new Set();

/** Of an old one the date is not in this window, so it is named. */
function countedOn(m: Milestone | null, today: string): string {
  if (m === null) return t('Somebody counts on this date', 'На эту дату рассчитывают');
  const day = dayLong(m.due, today);
  return t(`Somebody counts on ${day}`, `На ${day} рассчитывают`);
}

export function MilestoneDialog({ command, milestone: m, due: known = '', cards: chosen = [] }: MilestoneDialogProps) {
  const { board, now, send, onClose, on } = command;
  const id = m?.id;
  const inIt = useMemo(() => (id === undefined ? NONE : cardsIn(board, id)), [board, id]);
  // `null`: not touched, so it is as it stands on the board. That can become another one here, after a refusal.
  const [typed, setTyped] = useState<string | null>(null);
  const [switched, setSwitched] = useState<boolean | null>(null);
  const [title, pinned] = [typed ?? m?.title ?? '', switched ?? m?.pinned !== undefined];
  const [due, setDue] = useState(known);
  const [was, setWas] = useState(inIt);
  const [cards, setCards] = useState<ReadonlySet<string>>(() => (m === null ? new Set(chosen) : inIt));
  if (was !== inIt) {
    setWas(inIt);
    setCards(tickedAnew(cards, was, inIt));
  }
  // The same function every time: with a new one all the lines would be drawn anew.
  const tick = useMemo(() => on(setCards), [on]);

  const form = { title, pinned, cards };
  const change = m === null ? addOf(form, due) : editOf(m, was, form);
  const trouble = dayTrouble(due, now);
  const refusal = change === null || (m === null && !isWhole(due)) || trouble !== null ? null : refusalOf(board, change, now);
  return (
    <CommandDialog
      command={command}
      name={m === null ? 'new' : 'edit'}
      title={m === null ? t('New milestone', 'Новая контрольная точка') : t(`Edit "${m.title}"`, `Править "${m.title}"`)}
      button={m === null ? t('Set the milestone', 'Поставить точку') : t('Save', 'Сохранить')}
      isReady={title.trim() !== '' && (m !== null || (isWhole(due) && trouble === null)) && refusal === null}
      says={wordsOf(refusal)}
      first="field"
      onSend={() => (change === null ? onClose() : send(change))}
    >
      <CtbTextField label={t('What will be ready', 'Что будет готово')} value={title} onChange={on(setTyped)} />
      {m === null ? <DayField label={t('By what day', 'К какому дню')} value={due} onChange={on(setDue)} trouble={trouble} /> : null}
      {m === null || goesOn(m) ? (
        <>
          <div className={styles.pin}>
            <CtbSwitch isSelected={pinned} onChange={on(setSwitched)}>
              {countedOn(m, now.slice(0, 10))}
            </CtbSwitch>
            <span className={styles.note}>{t('If you have named this day to somebody: it will move only with a cause', 'Если назвали этот день кому-то ещё: сдвинуть его можно будет только с причиной')}</span>
          </div>
          <CardsFields board={board} own={m?.id ?? null} ticked={cards} onTick={tick} />
        </>
      ) : null}
    </CommandDialog>
  );
}
