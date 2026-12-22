// The filter is a view, not data, and both tabs share it: the board and the list show the same set. The search field stands
// next to it in the toolbar (ViewBar).
import { CtbButton, CtbCheckbox, CtbIcon, CtbObjectPicker, CtbPopover } from '../design-system';
import { DATA_CLASSES, TRACKS } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import { EMPTY_FILTER, ONLY, conditionsOf, toggled, valueTitle, valuesOf } from './view';
import type { KanbanFilter } from './view';
import styles from './Kanban.module.css';

/** The empty value has to be told apart from "any", and a picker has no empty keys. */
const KEY = 'v:';

export function FilterPopover() {
  const { filter, setFilter, visibleCards, board } = useKanban();
  const conditions = conditionsOf(filter);
  const update = (patch: Partial<KanbanFilter>) => setFilter({ ...filter, ...patch });
  const cards = board?.cards ?? [];

  const picker = (field: 'section' | 'ok_owner', label: string, chosen: string | null, choose: (value: string | null) => void) => {
    const values = valuesOf(cards, field);
    // One value for all the cards gives nothing to choose from.
    if (values.length < 2 && chosen === null) return null;
    return (
      <CtbObjectPicker
        label={label}
        placeholder={t('Any', 'Любой')}
        searchInList
        options={[
          { id: 'any', label: t('Any', 'Любой'), trace: '' },
          ...values.map((v) => ({ id: KEY + v, label: valueTitle(field, v), meta: String(cards.filter((c) => c[field] === v).length), trace: '' })),
        ]}
        selectedKey={chosen === null ? 'any' : KEY + chosen}
        onSelectionChange={(key) => choose(key === null || key === 'any' ? null : key.slice(KEY.length))}
      />
    );
  };

  return (
    <CtbPopover
      placement="bottom start"
      triggerVariant="icon"
      triggerLabel={conditions > 0 ? t(`Filter: ${conditions} set`, `Отбор: условий ${conditions}`) : t('Filter cards', 'Отбор карточек')}
      triggerClassName={conditions > 0 ? styles.filterActive : undefined}
      trigger={<CtbIcon name="filter" size="sm" />}
    >
      <div className={styles.filterPopover} data-kanban-filter="">
        <fieldset className={styles.filterGroup}>
          <legend className={styles.filterLegend}>{t('Show only', 'Только')}</legend>
          {ONLY.map((o) => (
            <CtbCheckbox key={o.id} isSelected={filter.only.has(o.id)} onChange={(on) => update({ only: toggled(filter.only, o.id, on) })}>
              {o.title}
            </CtbCheckbox>
          ))}
        </fieldset>
        {picker('section', t('Section', 'Раздел'), filter.section, (section) => update({ section }))}
        {picker('ok_owner', t('Who says OK', 'Владелец «ок»'), filter.owner, (owner) => update({ owner }))}
        <div className={styles.filterPair}>
          <fieldset className={styles.filterGroup}>
            <legend className={styles.filterLegend}>{t('Task size', 'Размер задачи')}</legend>
            {TRACKS.map((track) => (
              <CtbCheckbox key={track.id} isSelected={filter.tracks.has(track.id)} onChange={(on) => update({ tracks: toggled(filter.tracks, track.id, on) })}>
                {track.title}
              </CtbCheckbox>
            ))}
          </fieldset>
          <fieldset className={styles.filterGroup}>
            <legend className={styles.filterLegend}>{t('Data class', 'Класс данных')}</legend>
            {DATA_CLASSES.map((d) => (
              <CtbCheckbox key={d.id} isSelected={filter.dataClasses.has(d.id)} onChange={(on) => update({ dataClasses: toggled(filter.dataClasses, d.id, on) })}>
                {d.title}
              </CtbCheckbox>
            ))}
          </fieldset>
        </div>
        <div className={styles.filterFoot}>
          <span className={styles.filterCount}>{t(`${visibleCards.length} of ${cards.length} shown`, `Показано ${visibleCards.length} из ${cards.length}`)}</span>
          {/* Not disabled after a reset: a disabled button loses focus, and Esc stops closing the popover. */}
          <CtbButton variant="quiet" size="sm" onPress={() => setFilter({ ...EMPTY_FILTER, query: filter.query })}>
            {t('Reset', 'Сбросить')}
          </CtbButton>
        </div>
      </div>
    </CtbPopover>
  );
}
