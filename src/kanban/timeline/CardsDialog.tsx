// What has to be done by a day: the cards of one milestone, ticked on the board. Only that; its name and its date are changed on the scale.
import { useMemo, useState } from 'react';
import type { Milestone } from '../../domain/board';
import { t } from '../../i18n';
import { CardsFields } from './CardsFields';
import { CommandDialog } from './CommandDialog';
import type { Command } from './CommandDialog';
import { cardsIn, editOf, placesOf, tickedAnew } from './dialogs';
import { dayLong } from './words';
import styles from './dialogs.module.css';

export function CardsDialog({ command, milestone: m }: { readonly command: Command; readonly milestone: Milestone }) {
  const { board, now, on, send, onClose } = command;
  const inIt = useMemo(() => cardsIn(board, m.id), [board, m.id]);
  const [was, setWas] = useState(inIt);
  const [cards, setCards] = useState(inIt);
  if (was !== inIt) {
    setWas(inIt);
    setCards(tickedAnew(cards, was, inIt));
  }
  const tick = useMemo(() => on(setCards), [on]);
  const change = editOf(m, was, { title: m.title, pinned: m.pinned !== undefined, cards });
  return (
    <CommandDialog
      command={command}
      name="cards"
      title={t(`What is needed by ${dayLong(m.due, now.slice(0, 10))}: ${m.title}`, `Что нужно к ${dayLong(m.due, now.slice(0, 10))}: ${m.title}`)}
      button={t('Done', 'Готово')}
      isReady
      first="field"
      onSend={() => (change === null ? onClose() : send(change))}
    >
      <CardsFields board={board} own={m.id} groups={placesOf} ticked={cards} onTick={tick} />
      <p className={styles.note}>{t('A card is in one milestone only: one that is ticked here leaves the other. Accepted ones are not shown.', 'Карточка бывает только в одной точке: отмеченная перейдёт сюда. Принятые не показаны.')}</p>
    </CommandDialog>
  );
}
