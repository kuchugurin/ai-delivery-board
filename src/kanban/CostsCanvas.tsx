// A sheet of tiles on the canvas. A tile is taken by its head and put anywhere, and pulled by any edge or corner to any size. The dashed frame
// shows where it will stand, and the others make way at once. The same from the keyboard: arrows on the handle, with Shift for the size.
// What stands where is kept in this browser, for a wide window and for a narrow one apart. The rules are in layout.ts.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { CtbIcon } from '../design-system';
import { t } from '../i18n';
import { COLUMNS, heightOf, inOrder, moveTo, readLayout, resize, stacked, writeLayout } from './layout';
import type { Box, Layout, Side } from './layout';
import styles from './CostsCanvas.module.css';

/** The room inside a tile: its width in pixels, its height in rows of the sheet. */
export interface Room {
  readonly wide: number;
  readonly rows: number;
}
export interface Widget {
  readonly id: string;
  readonly title: string;
  /** Which part of the whole it is about, when that is chosen. */
  readonly about?: string;
  readonly info?: ReactNode;
  /** At the right of the title. */
  readonly side?: ReactNode | ((room: Room) => ReactNode);
  /** How many rows show all of it: in a narrow window it is that high, and on a phone as high as `tall`, if that is something else. */
  readonly need: number;
  readonly tall?: number;
  /** In a narrow window nothing stands beside it. */
  readonly alone?: boolean;
  /** How much of the head, from its end, the body takes for itself: the names of columns stand in line with the title. */
  readonly taken?: (room: Room) => number;
  readonly busy?: boolean;
  readonly body: (room: Room) => ReactNode;
}

/** A row of the sheet, and the space between tiles that is a part of it: the same as between the columns of the board. */
const ROW = 36;
const GAP = 12;
const PADDING = 16;

/** In a window narrower than this the tiles stand by two; on a phone one under another, and there is nothing to lay out. */
const WIDE = 1000;
const PHONE = 600;
type Kind = 'wide' | 'narrow';
export interface Sheet {
  readonly start: Layout;
  readonly mine: Readonly<Record<Kind, Layout | null>>;
  /** The person has laid it out in their own way. */
  readonly own: boolean;
  readonly put: (kind: Kind, m: Layout) => void;
  readonly reset: () => void;
}
const nameOf = (name: string, kind: Kind) => (kind === 'wide' ? name : `${name}-narrow`);
export function useSheet(name: string, start: Layout): Sheet {
  const key = [name, ...start.map((p) => p.id).sort()].join(' ');
  const read = () => ({ key, mine: { wide: readLayout(nameOf(name, 'wide'), start), narrow: readLayout(nameOf(name, 'narrow'), start) } });
  const [kept, setKept] = useState(read);
  const now = kept.key === key ? kept : read();
  if (now !== kept) setKept(now);
  return {
    start,
    mine: now.mine,
    own: now.mine.wide !== null || now.mine.narrow !== null,
    put: (kind, m) => {
      writeLayout(nameOf(name, kind), m);
      setKept({ key, mine: { ...now.mine, [kind]: m } });
    },
    reset: () => {
      for (const kind of ['wide', 'narrow'] as const) writeLayout(nameOf(name, kind), null);
      setKept({ key, mine: { wide: null, narrow: null } });
    },
  };
}

/** `x`, `y`: where it was taken, on the sheet. `dx`, `dy`: how far it is now, in pixels. Without `sides` it is moved. */
interface Hold {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly sides?: readonly Side[];
}
const HANDLES: readonly (readonly Side[])[] = [['top'], ['right'], ['bottom'], ['left'], ['top', 'left'], ['top', 'right'], ['bottom', 'left'], ['bottom', 'right']];
/** So close to the edge of the window the page goes on by itself. */
const EDGE = 56;

/** It is not drawn again while the tile is only carried. */
const Body = memo(({ widget, wide, rows }: { readonly widget: Widget } & Room) => <div className={styles.body}>{widget.body({ wide, rows })}</div>);

export function CostsCanvas({ label, sheet, widgets }: { readonly label: string; readonly sheet: Sheet; readonly widgets: readonly Widget[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hold, setHold] = useState<Hold | null>(null);
  const [said, setSaid] = useState('');
  // The order of reading is that of the places; it is not changed under the hand of the person who moves a tile.
  const [order] = useState(() => inOrder(sheet.mine.wide ?? sheet.start).map((p) => p.id));
  const pointer = useRef<{ readonly x: number; readonly y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (hold === null) return;
    const stop = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setHold(null);
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [hold]);

  const fixed = width < PHONE;
  const kind: Kind = width < WIDE ? 'narrow' : 'wide';
  const need = (id: string) => ((w) => (fixed ? w?.tall : undefined) ?? w?.need ?? 6)(widgets.find((w) => w.id === id));
  const alone = (id: string) => widgets.find((w) => w.id === id)?.alone === true;
  const wide = sheet.mine.wide ?? sheet.start;
  const base = fixed ? stacked(sheet.mine.narrow ?? wide, 1, need) : kind === 'wide' ? wide : (sheet.mine.narrow ?? stacked(wide, 2, need, alone));
  const step = (width + GAP) / COLUMNS;
  const placesOf = (h: Hold): Layout => {
    const from = base.find((p) => p.id === h.id);
    if (!from) return base;
    return h.sides ? resize(base, h.id, h.sides, h.dx / step, h.dy / ROW) : moveTo(base, h.id, from.x + h.dx / step, from.y + h.dy / ROW);
  };
  const held = hold !== null && (hold.dx !== 0 || hold.dy !== 0) ? hold : null;
  const places = held ? placesOf(held) : base;
  const boxOf = (p: Box) => ({ insetInlineStart: p.x * step, insetBlockStart: p.y * ROW, inlineSize: p.w * step - GAP, blockSize: p.h * ROW - GAP });
  /** Under the hand it goes with the pointer, not by steps. */
  const boxHeld = (p: Box, to: Box, h: Hold): CSSProperties => {
    const [a, b] = [boxOf(p), boxOf(to)];
    if (!h.sides) return { ...a, insetInlineStart: a.insetInlineStart + h.dx, insetBlockStart: a.insetBlockStart + h.dy };
    // Where the size can go no further, the edge stands there too.
    const near = (raw: number, there: number, by: number) => Math.min(there + by / 2, Math.max(there - by / 2, raw));
    const left = h.sides.includes('left') ? near(a.insetInlineStart + h.dx, b.insetInlineStart, step) : a.insetInlineStart;
    const top = h.sides.includes('top') ? near(a.insetBlockStart + h.dy, b.insetBlockStart, ROW) : a.insetBlockStart;
    const right = h.sides.includes('right') ? near(a.insetInlineStart + a.inlineSize + h.dx, b.insetInlineStart + b.inlineSize, step) : a.insetInlineStart + a.inlineSize;
    const bottom = h.sides.includes('bottom') ? near(a.insetBlockStart + a.blockSize + h.dy, b.insetBlockStart + b.blockSize, ROW) : a.insetBlockStart + a.blockSize;
    return { insetInlineStart: left, insetBlockStart: top, inlineSize: right - left, blockSize: bottom - top };
  };

  const point = useCallback((at: { readonly x: number; readonly y: number }) => {
    const box = ref.current?.getBoundingClientRect();
    return { x: at.x - (box?.left ?? 0), y: at.y - (box?.top ?? 0) };
  }, []);
  const follow = useCallback(() => {
    if (pointer.current === null) return;
    const { x, y } = point(pointer.current);
    setHold((h) => (h === null || (h.dx === 0 && h.dy === 0 && Math.hypot(x - h.x, y - h.y) < 4) ? h : { ...h, dx: x - h.x, dy: y - h.y }));
  }, [point]);
  const take = (id: string, sides?: readonly Side[]) => (e: PointerEvent<HTMLElement>) => {
    // Under a finger the head of a tile scrolls the page, and only its handle moves it.
    const inner = e.target instanceof Element ? e.target.closest('button, a, select') : null;
    if (e.button !== 0 || fixed || (inner && !inner.hasAttribute('data-grip')) || (!sides && !inner && e.pointerType === 'touch')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = { x: e.clientX, y: e.clientY };
    setHold({ id, ...point(pointer.current), dx: 0, dy: 0, ...(sides ? { sides } : {}) });
  };
  const move = (e: PointerEvent) => {
    if (hold === null) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    follow();
  };
  const drop = () => {
    if (places !== base) sheet.put(kind, places);
    setHold(null);
  };
  const hands = { onPointerMove: move, onPointerUp: drop, onPointerCancel: () => setHold(null), onLostPointerCapture: () => setHold(null) };

  // A tile is carried to a place that is not on the screen: the page goes on under it.
  const carried = held !== null;
  useEffect(() => {
    if (!carried) return;
    let el = ref.current?.parentElement ?? null;
    while (el && !(/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)) el = el.parentElement;
    const scroller = el ?? document.scrollingElement;
    let frame = 0;
    const go = () => {
      frame = requestAnimationFrame(go);
      const at = pointer.current;
      if (at === null || !scroller) return;
      const by = at.y > innerHeight - EDGE ? (at.y - innerHeight + EDGE) / 4 : at.y < EDGE ? (at.y - EDGE) / 4 : 0;
      const was = scroller.scrollTop;
      if (by !== 0) scroller.scrollTop += by;
      if (scroller.scrollTop !== was) follow();
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, [carried, follow]);

  const byKey = (id: string, title: string) => (e: KeyboardEvent) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const)[e.key as 'ArrowLeft'] as readonly [number, number] | undefined;
    const from = base.find((p) => p.id === id);
    if (by === undefined || !from) return;
    e.preventDefault();
    e.stopPropagation();
    const to = e.shiftKey ? resize(base, id, ['right', 'bottom'], by[0], by[1]) : moveTo(base, id, from.x + by[0], from.y + by[1]);
    const place = to.find((p) => p.id === id);
    if (to === base || !place) return setSaid(t('No further this way', 'Дальше в эту сторону некуда'));
    sheet.put(kind, to);
    setSaid(e.shiftKey ? t(`${title}: ${place.w} of ${COLUMNS} wide, ${place.h} high`, `${title}: ширина ${place.w} из ${COLUMNS}, высота ${place.h}`) : t(`${title}: column ${place.x + 1}, row ${place.y + 1}`, `${title}: столбец ${place.x + 1}, строка ${place.y + 1}`));
  };

  const sorted = [...widgets].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <div
      ref={ref}
      className={styles.sheet}
      role="group"
      aria-label={label}
      // While a tile is carried there is room for it under all the others.
      style={{ blockSize: width === 0 ? undefined : (carried ? Math.max(heightOf(base), heightOf(places)) + 8 : heightOf(places)) * ROW - GAP }}
      data-hold={held ? (held.sides ? 'size' : 'move') : undefined}
    >
      {width === 0
        ? null
        : sorted.map((w) => {
            const place = places.find((p) => p.id === w.id);
            const from = base.find((p) => p.id === w.id);
            if (!place || !from) return null;
            const up = held?.id === w.id ? held : null;
            const room: Room = { wide: place.w * step - GAP - 2 * PADDING, rows: place.h };
            const side = typeof w.side === 'function' ? w.side(room) : w.side;
            return (
              <div key={w.id} className={styles.slot} data-place={`${place.x} ${place.y} ${place.w} ${place.h}`}>
                {up ? <div className={styles.ghost} style={boxOf(place)} /> : null}
                <section className={styles.tile} data-tile={w.id} data-up={up ? '' : undefined} data-busy={w.busy ? '' : undefined} aria-label={w.title} style={up ? boxHeld(from, place, up) : boxOf(place)}>
                  <div className={styles.inside}>
                    <header className={styles.head} data-fixed={fixed ? '' : undefined} style={w.taken ? { paddingInlineEnd: PADDING + w.taken(room) } : undefined} onPointerDown={take(w.id)} {...hands}>
                      <h3>
                        {w.title}
                        {w.about ? <span>{w.about}</span> : null}
                      </h3>
                      {w.info ? <span className={styles.info}>{w.info}</span> : null}
                      {side ? <span className={styles.side}>{side}</span> : null}
                      {fixed ? null : (
                        <button
                          type="button"
                          className={styles.grip}
                          data-grip=""
                          aria-label={t(`Move "${w.title}"`, `Переставить "${w.title}"`)}
                          title={t('Drag it anywhere, pull an edge or a corner for the size. From the keyboard: arrows, with Shift for the size', 'Перетащите куда угодно, за край или угол измените размер. С клавиатуры: стрелки, с Shift - размер')}
                          onKeyDown={byKey(w.id, w.title)}
                        >
                          <CtbIcon name="grip" size="sm" />
                        </button>
                      )}
                    </header>
                    <Body widget={w} {...room} />
                  </div>
                  {fixed ? null : HANDLES.map((sides) => <span key={sides.join(' ')} className={styles.pull} data-pull={sides.join(' ')} onPointerDown={take(w.id, sides)} {...hands} aria-hidden />)}
                </section>
              </div>
            );
          })}
      <p className={styles.said} role="status">
        {said}
      </p>
    </div>
  );
}
