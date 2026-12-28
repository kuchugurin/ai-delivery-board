// The tab "Requirements": everything that was accepted once and has to go on holding, by the sections of the board, and what humans have changed. There is
// nothing broken here: such work is not accepted. A row opens the card that showed it the last time.
import { useState, useSyncExternalStore } from 'react';
import { CtbEmptyState, CtbIcon, CtbMenu, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData } from '../design-system';
import { standingsOf, turnsOf } from '../domain/requirements';
import type { Standing } from '../domain/requirements';
import { t } from '../i18n';
import { OPEN_TAB, keepFocus } from './focus';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { proofWords, turnedWords } from './requirements';
import { TurnForm } from './TurnForm';
import styles from './Kanban.module.css';
import own from './Requirements.module.css';

/** Less than this has no room for five columns: what they say stands under the words of the requirement. */
const NARROW = '(max-width: 52rem)';
const onNarrow = (changed: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

const HEAD = 'section:';
const columns = (narrow: boolean): CtbTableColumn[] => [
  { id: 'text', label: t('Requirement', 'Требование'), isRowHeader: true, width: 'minmax(0, 5fr)' },
  ...(narrow
    ? []
    : [
        { id: 'now', label: t('Now', 'Сейчас'), width: 'minmax(0, 2fr)' },
        { id: 'proof', label: t('Shown by', 'Чем проверено'), width: 'minmax(0, 2fr)' },
        { id: 'on', label: t('On', 'На чём'), width: '160px' },
      ]),
  { id: 'menu', label: t('Actions', 'Действия'), labelHidden: true, width: '48px' },
];

const nowWords = ({ state, missed, requirement: { card } }: Standing): string =>
  ({
    holds: t('holds', 'держится'),
    changed: t('changed, not checked', 'изменено, не проверено'),
    missed: t(`not checked in ${missed}`, `не проверено в ${missed}`),
    reopened: t(`${card} is in work again`, `${card} снова в работе`),
  })[state];
const day = (at: string): string => formatDate(at.slice(0, 10));

export function KanbanRequirements() {
  const { board, can, filter, turning, askTurn, openCardRef } = useKanban();
  const narrow = useSyncExternalStore(onNarrow, () => window.matchMedia(NARROW).matches);
  const [menu, setMenu] = useState<{ readonly id: string; readonly anchor: Element } | null>(null);
  if (board === null) return null;
  const q = filter.query.trim().toLowerCase();
  const found = ({ requirement: r, shown }: Standing) => q === '' || [r.id, r.text, r.section, r.card, shown.card].some((x) => x.toLowerCase().includes(q));
  const groups = standingsOf(board)
    .map((g) => ({ ...g, list: g.list.filter(found) }))
    .filter((g) => g.list.length > 0);
  const shownOn = new Map(groups.flatMap((g) => g.list.map((s) => [s.requirement.id, s.shown.card] as const)));
  const turns = turnsOf(board).filter((x) => q === '' || [x.id, x.was, x.now ?? '', x.reason].some((w) => w.toLowerCase().includes(q)));
  const mine = can.write && can.lead;

  const row = (s: Standing): CtbTableRowData => {
    const { requirement: r, shown } = s;
    const now = <span data-state={s.state} className={own.now}>{nowWords(s)}</span>;
    const words = proofWords(shown.proof, can.folder);
    const proof = <span title={shown.proof.result}>{shown.proof.test === undefined ? words : <strong className={own.test}>{words}</strong>}</span>;
    const on = `${shown.card} · ${day(shown.at)}`;
    return {
      id: r.id,
      text: (
        <span className={own.text}>
          <span>{r.text}</span>
          {narrow ? (
            <span className={own.under}>
              {now} · {proof} · {on}
            </span>
          ) : null}
        </span>
      ),
      now,
      proof,
      on,
      menu: mine ? (
        <button
          type="button"
          className={styles.rowMenu}
          aria-label={t(`Actions with "${r.text}"`, `Действия с "${r.text}"`)}
          aria-haspopup="menu"
          data-requirement-menu={r.id}
          // The row opens the card on a press; the button keeps the press to itself.
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ' ? e.stopPropagation() : undefined)}
          onClick={(e) => {
            e.stopPropagation();
            setMenu({ id: r.id, anchor: e.currentTarget });
          }}
        >
          <CtbIcon name="more" size="sm" />
        </button>
      ) : null,
    };
  };
  const rows = groups.flatMap((g): CtbTableRowData[] => [{ id: HEAD + g.section, text: <span className={styles.group}>{g.section === '' ? t('Without a section', 'Без раздела') : g.section}</span> }, ...g.list.map(row)]);
  const asked = turning !== null && turning.card === null ? board.requirements?.list.find((r) => r.id === turning.id && r.dropped === undefined) : undefined;

  return (
    <div className={`${styles.register} ${own.page}`} data-kanban-requirements="">
      <div className={own.scroll}>
        {/* The table says nothing of a menu that is open: its rows are drawn once more only for other words. */}
        <CtbTable
          ariaLabel={t('Requirements', 'Требования')}
          className={own.table}
          columns={columns(narrow)}
          rows={rows}
          selectionMode="single"
          selectedKeys={new Set()}
          onSelectionChange={(keys) => {
            const [id] = keys === 'all' ? [] : [...keys];
            const card = id === undefined ? undefined : shownOn.get(id);
            if (card !== undefined) openCardRef(card);
          }}
          rowAttributes={(r): Record<string, string> => (r.id.startsWith(HEAD) ? { 'data-kanban-group': r.id.slice(HEAD.length) } : { 'data-kanban-requirement': r.id })}
          emptyContent={
            <CtbEmptyState
              icon="pin"
              title={q === '' ? t('Nothing is pinned', 'Ничего не закреплено') : t('Nothing found', 'Ничего не найдено')}
              description={q === '' ? t('When you accept work, press the pin beside a criterion that has to hold later too.', 'Когда принимаете работу, нажмите булавку у критерия, который должен держаться и дальше.') : t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')}
            />
          }
        />
        {turns.length === 0 ? null : (
          <section className={own.turns} aria-label={t('What was changed', 'Что меняли')}>
            <h2 className={own.turnsHead}>{t('What was changed', 'Что меняли')}</h2>
            <ul>
              {turns.map((x) => (
                <li key={`${x.id}:${x.at}:${x.now === null ? 'drop' : 'change'}`}>
                  {turnedWords(x, can.folder)}, {day(x.at)}: {x.reason}. {t('It was', 'Было')}: {x.was}
                  {x.card === undefined ? null : (
                    <>
                      {' '}
                      <button type="button" className={own.link} onClick={() => openCardRef(x.card as string)}>
                        {x.card}
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {asked === undefined || turning === null ? null : (
        <div className={own.bar}>
          <TurnForm key={`${turning.id}:${turning.do}`} requirement={asked} turning={turning} onDone={() => keepFocus(`[data-requirement-menu="${CSS.escape(asked.id)}"]`, OPEN_TAB)} />
        </div>
      )}
      <CtbMenu
        label={t('Actions with the requirement', 'Действия с требованием')}
        anchor={menu?.anchor ?? null}
        items={[
          { id: 'change', label: t('Change', 'Изменить'), icon: 'edit' },
          { id: 'drop', label: t('Drop', 'Снять'), icon: 'close' },
        ]}
        onAction={(act) => (menu === null ? undefined : askTurn({ id: menu.id, do: act === 'drop' ? 'drop' : 'change', card: null }))}
        onClose={() => setMenu(null)}
      />
    </div>
  );
}
