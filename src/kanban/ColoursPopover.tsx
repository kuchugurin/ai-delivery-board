// The colours of the cards, behind one icon: the switch, what a colour stands for, and the list of the values with their full
// names. A value is a filter too: a press leaves only its cards.
import { CtbIcon, CtbPopover, CtbRadioGroup, CtbSwitch } from '../design-system';
import type { Board, DataClassId, TrackId } from '../domain/board';
import { t } from '../i18n';
import { markStyle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { COLOURS, colourOf, marksOf, toggled, valueTitle } from './view';
import type { ColourField } from './view';
import styles from './Kanban.module.css';

export function ColoursPopover() {
  const { board, view, setView } = useKanban();
  if (board === null) return null;
  const colour = colourOf(view, board.cards);
  return (
    <CtbPopover placement="bottom end" triggerVariant="icon" triggerLabel={t('Colours of the cards', 'Цвета карточек')} trigger={<CtbIcon name="palette" size="sm" />}>
      <div className={styles.colours} data-kanban-colours="">
        {/* The switch stays in its place when the rest goes: the keyboard focus is on it. */}
        <CtbSwitch isSelected={view.coloured} onChange={(coloured) => setView({ ...view, coloured })}>
          {t('Colours of the cards', 'Цвета карточек')}
        </CtbSwitch>
        {colour === 'none' ? null : (
          <>
            <CtbRadioGroup
              label={t('What a colour stands for', 'Что значит цвет')}
              labelHidden
              variant="segmented"
              items={COLOURS.map((c) => ({ value: c.id, label: c.title }))}
              value={colour}
              onChange={(v) => setView({ ...view, colour: v as ColourField })}
            />
            <Legend board={board} colour={colour} />
          </>
        )}
      </div>
    </CtbPopover>
  );
}

function Legend({ board, colour }: { readonly board: Board; readonly colour: ColourField }) {
  const { filter, setFilter } = useKanban();
  const chosen = (value: string) =>
    colour === 'section' ? filter.section === value : colour === 'track' ? filter.tracks.has(value as TrackId) : filter.dataClasses.has(value as DataClassId);
  const toggle = (value: string) =>
    setFilter(
      colour === 'section'
        ? { ...filter, section: filter.section === value ? null : value }
        : colour === 'track'
          ? { ...filter, tracks: toggled(filter.tracks, value as TrackId) }
          : { ...filter, dataClasses: toggled(filter.dataClasses, value as DataClassId) },
    );
  const values = [...marksOf(board, colour)]
    .map(([value, slot]) => ({ value, slot, cards: board.cards.filter((c) => c[colour] === value).length }))
    .filter((v) => v.cards > 0);
  return (
    <div className={styles.legend} role="group" aria-label={t('A press leaves only these cards', 'Нажатие оставляет только эти карточки')} data-kanban-legend={colour}>
      {values.map((v) => (
        <button key={v.value} type="button" className={styles.legendItem} aria-pressed={chosen(v.value)} onClick={() => toggle(v.value)}>
          <span className={styles.legendDot} style={markStyle(v.slot)} aria-hidden="true" />
          <span className={styles.legendName}>{valueTitle(colour, v.value)}</span>
          <span className={styles.legendCount}>{v.cards}</span>
        </button>
      ))}
    </div>
  );
}
