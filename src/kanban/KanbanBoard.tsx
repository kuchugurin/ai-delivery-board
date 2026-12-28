// The board on a canvas: eight stages in a row, cards moved by hand. Grouped, it gets a row for every section, track, data
// class, person who accepts or milestone; a drag then changes the stage, and the card stays in its row.
//
// THE RULES ARE THE SERVER'S, FROM THE SAME MODULE (`whyNot`). While a card is carried, a column that will not take it
// says why before it is dropped. The server still decides; the board only warns.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { CtbFieldInfo, CtbIcon } from '../design-system';
import { STAGES, isWipStage, stageCards, wipCount } from '../domain/board';
import type { Card, CardFields, StageId } from '../domain/board';
import { t } from '../i18n';
import { CanvasWorkspace } from '../workspace/CanvasWorkspace';
import { BringCards } from './CardsFile';
import { CardMenu } from './CardMenu';
import type { CardMenuHandle, Place } from './CardMenu';
import { KanbanCard, markStyle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { mayChange, whyNot } from './abilities';
import { MilestoneHead } from './MilestoneHead';
import { QuickAdd } from './QuickAdd';
import { WipEditor } from './WipEditor';
import { colourOf, filterIsActive, groupOf, isOver, marksOf, valueBy, valueTitle, valuesOf } from './view';
import type { GroupField } from './view';
import { TogetherButton } from './queue/QueueHere';
import { NATURAL_WIDTH } from './useZoom';
import styles from './Kanban.module.css';

const DRAG_THRESHOLD = 4;

/** The row a card gets when nothing is said about it. */
const NEW_CARD_ROW: Readonly<Record<GroupField, string>> = { section: '', ok_owner: '', track: 'small', data_class: 'internal', milestone: '' };

interface DropTarget {
  readonly stage: StageId;
  readonly beforeId: string | null;
  /** Dropped over another row of a grouped board: the card goes to the end of the stage in its own row. */
  readonly away: boolean;
  /** Why not here; `null` means it can go here. */
  readonly refusal: string | null;
}

interface DragState {
  readonly card: Card;
  readonly target: DropTarget | null;
  readonly x: number;
  readonly y: number;
  /** Where the card was grabbed, so that it does not jump under the pointer. */
  readonly grabX: number;
  readonly grabY: number;
  /** Width of the ghost on screen and height of the slot in the board layout, which has its own zoom. */
  readonly screenW: number;
  readonly layoutH: number;
}

export function KanbanBoard({ zoom, viewportRef }: { readonly zoom: number; readonly viewportRef: RefObject<HTMLDivElement> }) {
  const { board, meta, git, claims, pulls, dialog, visibleCards, view, filter, moveCard, openDialog, showNotice, saving, can } = useKanban();
  const menu = useRef<CardMenuHandle>(null);
  const openMenu = useCallback((card: Card, anchor: Element) => menu.current?.open(card, anchor), []);
  const openLinks = useCallback((card: Card, anchor: Element) => menu.current?.links(card, anchor), []);

  const [drag, setDrag] = useState<DragState | null>(null);
  /** The rows a person has folded (`false`) or unfolded. */
  const [rowsOpen, setRowsOpen] = useState<ReadonlyMap<string, boolean>>(new Map());
  const gesture = useRef<{ card: Card; x: number; y: number; element: HTMLElement; started: boolean } | null>(null);

  // Both are the same function on every render, or the remembered cards would be drawn anew on each step of a drag.
  const onCardPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, card: Card) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button') !== null) return;
    gesture.current = { card, x: event.clientX, y: event.clientY, element: event.currentTarget, started: false };
    try {
      viewportRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* without capture, dragging works while the pointer is over the board */
    }
  }, [viewportRef]);
  const openCard = useCallback((card: Card) => openDialog({ kind: 'edit', id: card.id }), [openDialog]);

  const colour = colourOf(view, board?.cards ?? []);
  const marks = useMemo(() => (board === null || colour === 'none' ? null : marksOf(board, colour)), [board, colour]);
  const docs = useMemo(() => new Set(meta?.pdlc_dirs ?? []), [meta]);
  const by = board === null ? 'none' : groupOf(view, board);
  const rowOf = useMemo(() => (board === null || by === 'none' ? () => '' : valueBy(by, board)), [board, by]);
  const cells = useMemo(() => {
    const out = new Map<string, Card[]>();
    for (const c of visibleCards) {
      const key = `${rowOf(c)}|${c.stage}`;
      const cell = out.get(key);
      if (cell) cell.push(c);
      else out.set(key, [c]);
    }
    return out;
  }, [visibleCards, rowOf]);

  if (board === null) return null;
  const group = by === 'none' ? null : by;
  const cellOf = (row: string, stage: StageId): readonly Card[] => cells.get(`${row}|${stage}`) ?? [];

  /** The order in a column by the keyboard: past the next card on the screen, whatever the filter hides between them. */
  const placeOf = (card: Card): Place => {
    const cell = cellOf(rowOf(card), card.stage);
    const at = cell.findIndex((c) => c.id === card.id);
    return { up: at > 0 ? cell[at - 1]?.id : undefined, down: at < 0 || at === cell.length - 1 ? undefined : (cell[at + 2]?.id ?? null) };
  };

  /** What is under the pointer. We ask the DOM instead of computing rectangles: the canvas zooms and scrolls. */
  const targetAt = (clientX: number, clientY: number, moving: Card): DropTarget | null => {
    const column = document.elementFromPoint(clientX, clientY)?.closest('[data-kanban-column]');
    const stage = column?.getAttribute('data-kanban-column') as StageId | null | undefined;
    if (column == null || stage == null) return null;
    const away = (column.getAttribute('data-kanban-row') ?? '') !== rowOf(moving);
    const refusal = whyNot(board, moving, stage, can);
    if (refusal !== null || away) return { stage, beforeId: null, away, refusal };
    // The place in a stage goes by the middle of a card: above it means "before".
    for (const el of column.querySelectorAll('[data-kanban-card]')) {
      const id = el.getAttribute('data-kanban-card');
      if (id === moving.id) continue;
      const box = el.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) return { stage, beforeId: id, away, refusal: null };
    }
    return { stage, beforeId: null, away, refusal: null };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (g === null) return;
    if (!g.started) {
      if (!mayChange(can, g.card)) return;
      if (Math.abs(event.clientX - g.x) < DRAG_THRESHOLD && Math.abs(event.clientY - g.y) < DRAG_THRESHOLD) return;
      g.started = true;
    }
    autoScroll(viewportRef.current, event.clientX, event.clientY);
    const target = targetAt(event.clientX, event.clientY, g.card);
    setDrag((prev) => {
      if (prev !== null) return { ...prev, target, x: event.clientX, y: event.clientY };
      // Geometry is measured once, while the card is still in the column: the next frame has an empty slot there.
      const box = g.element.getBoundingClientRect();
      return {
        card: g.card,
        target,
        x: event.clientX,
        y: event.clientY,
        grabX: g.x - box.left,
        grabY: g.y - box.top,
        screenW: box.width,
        layoutH: g.element.offsetHeight,
      };
    });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const g = gesture.current;
    gesture.current = null;
    setDrag(null);
    if (g === null) return;
    // Pressed and released in place: not a drag, but "open the card".
    if (!g.started) {
      if (event.type === 'pointerup') openCard(g.card);
      return;
    }
    const target = targetAt(event.clientX, event.clientY, g.card);
    if (target === null || event.type === 'pointercancel') return;
    if (target.refusal !== null) {
      showNotice(target.refusal);
      return;
    }
    // Dropped where it was: no command, or an empty record would land in the card's history. "Where it was" is what the
    // person sees: the same card stands after it.
    if (target.stage === g.card.stage) {
      const cell = cellOf(rowOf(g.card), target.stage);
      const next = cell[cell.findIndex((c) => c.id === g.card.id) + 1]?.id ?? null;
      if (target.away || next === target.beforeId) return;
    }
    void moveCard(g.card.id, target.stage, target.beforeId).then((r) => {
      if (!r.ok && r.message) showNotice(r.message);
    });
  };

  const slot = <span className={styles.dropSlot} style={{ blockSize: `${drag?.layoutH ?? 0}px` }} />;
  const targetIn = (stage: StageId) => (drag?.target?.stage === stage ? drag.target : null);

  const face = (card: Card) => ({
    card,
    hasDocs: docs.has(card.id),
    markSlot: marks?.get(colour === 'none' ? '' : card[colour]),
    facts: view.facts,
    // The heading of the row says it already.
    rowSaysSection: group === 'section',
  });

  const cardsIn = (stage: StageId, row: string) => {
    // The column does not show the card being carried: its ghost follows the pointer.
    const visible = cellOf(row, stage).filter((c) => c.id !== drag?.card.id);
    const target = targetIn(stage);
    const here = target !== null && target.refusal === null && drag !== null && rowOf(drag.card) === row ? target : null;
    return (
      <div className={styles.columnCards}>
        {board.cards.length === 0 && stage === 'inbox' && group === null && can.write ? (
          <BringCards />
        ) : visible.length === 0 && here === null && group === null ? (
          <p className={styles.columnEmpty}>{stageCards(board, stage).some((c) => c.id !== drag?.card.id) ? t('No cards match the filter', 'Под отбор карточек нет') : t('Empty', 'Пусто')}</p>
        ) : (
          visible.map((card) => (
            <div key={card.id} className={styles.cardSlot}>
              {here?.beforeId === card.id ? slot : null}
              <KanbanCard
                {...face(card)}
                selected={dialog?.kind === 'edit' && dialog.id === card.id}
                commit={git?.cards[card.id]}
                held={claims[card.id]}
                pull={pulls?.cards[card.id]?.[0]}
                onPointerDown={onCardPointerDown}
                onOpen={openCard}
                onMenu={openMenu}
                onLinks={openLinks}
              />
            </div>
          ))
        )}
        {here !== null && here.beforeId === null ? slot : null}
      </div>
    );
  };

  const head = (stage: (typeof STAGES)[number]) => {
    const wip = isWipStage(stage.id) ? board.wip[stage.id] : null;
    const all = stageCards(board, stage.id).length;
    const n = wip === null ? all : wipCount(board, stage.id);
    // The column shows more cards than its limit counts, so the hint says which.
    const idle = n < all ? t(`. Not counted, from cancelled milestones: ${all - n}`, `. Не считая карточек отменённых точек: ${all - n}`) : '';
    const target = targetIn(stage.id);
    return (
      <>
        <header className={styles.columnHead} data-over-limit={wip !== null && n > wip ? '' : undefined}>
          <span className={styles.columnTitle}>{stage.title}</span>
          <span
            className={styles.columnCount}
            data-full={wip !== null && n >= wip ? '' : undefined}
            title={wip === null ? t(`Cards: ${n}`, `Карточек: ${n}`) : t(`${n} in the stage, WIP limit ${wip}`, `В стадии ${n}, WIP-лимит ${wip}`) + idle}
          >
            {wip === null ? n : t(`${n} of ${wip}`, `${n} из ${wip}`)}
          </span>
          <CtbFieldInfo label={stage.title} meaning={stage.hint} />
          {wip !== null && isWipStage(stage.id) && can.lead ? (
            <span className={styles.columnActions}>
              <WipEditor stage={stage.id} limit={wip} />
            </span>
          ) : null}
          {stage.id === 'verify' ? <TogetherButton /> : null}
        </header>
        {target?.refusal ? (
          <p className={styles.dropNote} data-kanban-drop-note={stage.id}>
            <CtbIcon name="lock" size="sm" />
            {target.refusal}
          </p>
        ) : null}
      </>
    );
  };

  const tone = (stage: StageId, row: string) => {
    const target = targetIn(stage);
    const mine = drag !== null && rowOf(drag.card) === row;
    return { 'data-drop': target !== null && target.refusal === null && mine ? '' : undefined, 'data-refused': target?.refusal && mine ? '' : undefined };
  };
  const addTo = (row: string) => (
    <div className={styles.columnFoot}>
      <QuickAdd fields={group === null || row === '' ? undefined : ({ [group]: row } as Partial<CardFields>)} />
    </div>
  );

  // The row is at least as wide as the window and as its natural width; columns share the rest.
  const size = { zoom, minInlineSize: `max(100%, ${NATURAL_WIDTH}px)` };
  const flat = () => (
    <div className={styles.board} style={size}>
      {STAGES.map((stage) => (
        <section key={stage.id} className={styles.column} data-kanban-column={stage.id} data-kanban-row="" {...tone(stage.id, '')} aria-label={stage.title}>
          {head(stage)}
          {cardsIn(stage.id, '')}
          {stage.id === 'inbox' && can.write ? addTo('') : null}
        </section>
      ))}
    </div>
  );
  const grouped = (field: NonNullable<typeof group>) => {
    const filled = valuesOf(board.cards, field, board).filter((row) => visibleCards.some((c) => rowOf(c) === row));
    // With nothing to show there is still a row where the first card is added.
    const rows = filled.length > 0 ? filled : [NEW_CARD_ROW[field]];
    return (
      <div className={styles.lanes} style={size}>
        <div className={styles.laneHeads}>
          {STAGES.map((stage) => (
            <div key={stage.id} className={styles.laneStage}>
              {head(stage)}
            </div>
          ))}
        </div>
        {filled.length > 0 ? null : <p className={styles.columnEmpty}>{board.cards.length === 0 ? t('No cards yet', 'Карточек пока нет') : t('No cards match the filter', 'Под отбор карточек нет')}</p>}
        {rows.map((row) => {
          const over = isOver(field, row, board);
          // What was searched for is not hidden in a row that nobody has folded.
          const open = rowsOpen.get(row) ?? (!over || filterIsActive(filter));
          const title = valueTitle(field, row, board);
          const slotOfRow = field === colour ? marks?.get(row) : undefined;
          const count = visibleCards.filter((c) => rowOf(c) === row).length;
          return (
            <section key={row} className={styles.lane} aria-label={title} data-kanban-lane={row}>
              <button type="button" className={styles.laneTitle} aria-expanded={open} onClick={() => setRowsOpen((was) => new Map(was).set(row, !open))}>
                <CtbIcon name={open ? 'chevron-down' : 'chevron-right'} size="sm" />
                {slotOfRow === undefined ? null : <span className={styles.legendDot} style={markStyle(slotOfRow)} aria-hidden="true" />}
                {field === 'milestone' ? <MilestoneHead board={board} value={row} /> : <span className={styles.laneName}>{title}</span>}
                <span className={styles.columnCount}>{count}</span>
              </button>
              {open ? (
                <div className={styles.laneRow}>
                  {STAGES.map((stage) => (
                    <div key={stage.id} className={styles.laneCell} data-kanban-column={stage.id} data-kanban-row={row} {...tone(stage.id, row)} role="group" aria-label={`${title}, ${stage.title}`}>
                      {cardsIn(stage.id, row)}
                      {stage.id === 'inbox' && can.write && !over ? addTo(row) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    );
  };

  return (
    <CanvasWorkspace label={t('Task board', 'Доска задач')}>
      <div
        className={styles.viewport}
        ref={viewportRef}
        data-kanban-board=""
        data-dragging={drag === null ? undefined : ''}
        data-saving={saving ? '' : undefined}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {group === null ? flat() : grouped(group)}
        {drag === null ? null : (
          // The ghost lives in screen pixels outside the board and catches nothing, or `elementFromPoint` would find it.
          // It repeats the board zoom as a transform, so it is the size of the card.
          <div
            className={styles.dragLayer}
            style={{
              insetInlineStart: drag.x - drag.grabX,
              insetBlockStart: drag.y - drag.grabY,
              inlineSize: drag.screenW / zoom,
              transform: `scale(${zoom})`,
            }}
          >
            <KanbanCard {...face(drag.card)} ghost />
          </div>
        )}
      </div>
      <CardMenu ref={menu} placeOf={placeOf} />
    </CanvasWorkspace>
  );
}

/** A card carried to the edge scrolls the board: eight stages do not fit, and neither do many rows; the hand is busy. */
function autoScroll(viewport: HTMLElement | null, x: number, y: number): void {
  if (viewport === null) return;
  const box = viewport.getBoundingClientRect();
  const EDGE = 48;
  const STEP = 18;
  if (x < box.left + EDGE) viewport.scrollLeft -= STEP;
  else if (x > box.right - EDGE) viewport.scrollLeft += STEP;
  if (y < box.top + EDGE) viewport.scrollTop -= STEP;
  else if (y > box.bottom - EDGE) viewport.scrollTop += STEP;
  const list = document.elementFromPoint(x, y)?.closest(`.${styles.columnCards}`);
  if (list instanceof HTMLElement) {
    const lb = list.getBoundingClientRect();
    if (y < lb.top + EDGE) list.scrollTop -= STEP;
    else if (y > lb.bottom - EDGE) list.scrollTop += STEP;
  }
}
