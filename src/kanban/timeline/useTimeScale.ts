// What the person has chosen to see of the timeline: how close it is looked at, which of its days are in the window, what is unfolded. The control stands in the toolbar
// and the scale under it, so both are given the same state; it lives as long as the project is open.
import { useCallback, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { toggled } from '../view';

/** `left`: the day at the left edge of the window, counted from 1970 with its part, so that it stays there when the scale gets other days. */
export interface View {
  readonly px: number;
  readonly left: number;
}
/** What is on the screen now. Only the scale itself knows how wide it is. */
export interface Seen extends View {
  /** Pixels a day when all of it fits the window. */
  readonly fitted: number;
  /** How many days are in the window. */
  readonly days: number;
  readonly today: number;
}

/** Pixels a day: closer there is nothing more to see. */
const CLOSEST = 40;
const STEP = 1.5;

export interface TimeScale {
  /** `null`: the whole plan fits the window. */
  readonly view: View | null;
  /** Pixels a day now; 0: there is no scale on the screen. */
  readonly px: number;
  readonly fits: boolean;
  readonly closest: boolean;
  readonly closer: () => void;
  readonly further: () => void;
  readonly fit: () => void;
  /** How many times "fit" was asked for: the scale chooses its days anew. */
  readonly rounds: number;
  readonly show: (view: View | null) => void;
  /** The scale says what is on the screen. */
  readonly tell: (seen: Seen | null) => void;
  /** Milestones and other rows that are unfolded; `null`: nothing has been chosen yet. */
  readonly open: ReadonlySet<string> | null;
  readonly fold: (row: string) => void;
  readonly unfold: (rows: readonly string[]) => void;
  /** The last milestone that was asked for and shown (askedMilestone in KanbanProvider). */
  readonly shown: MutableRefObject<number>;
}

export function useTimeScale(): TimeScale {
  const [view, show] = useState<View | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  const [rounds, setRounds] = useState(0);
  const [{ px, fitted }, setSize] = useState({ px: 0, fitted: 0 });
  const seen = useRef<Seen | null>(null);
  const shown = useRef(0);
  const fold = useCallback((row: string) => setOpen((was) => toggled(was ?? new Set(), row)), []);
  const unfold = useCallback((rows: readonly string[]) => setOpen((was) => new Set([...(was ?? []), ...rows])), []);
  const tell = useCallback((next: Seen | null) => {
    seen.current = next;
    setSize((was) => (was.px === (next?.px ?? 0) && was.fitted === (next?.fitted ?? 0) ? was : { px: next?.px ?? 0, fitted: next?.fitted ?? 0 }));
  }, []);
  const zoom = useCallback((times: number) => {
    const now = seen.current;
    if (now === null) return;
    const next = Math.min(CLOSEST, now.px * times);
    if (next <= now.fitted * 1.01) return show(null);
    // Today keeps its place while it is in the window; otherwise the middle does.
    const still = now.today > now.left && now.today < now.left + now.days ? now.today : now.left + now.days / 2;
    show({ px: next, left: still - ((still - now.left) * now.px) / next });
  }, []);
  const closer = useCallback(() => zoom(STEP), [zoom]);
  const further = useCallback(() => zoom(1 / STEP), [zoom]);
  const fit = useCallback(() => {
    show(null);
    setRounds((n) => n + 1);
  }, []);
  return useMemo(
    () => ({ view, px, fits: px <= fitted, closest: px >= CLOSEST, closer, further, fit, rounds, show, tell, open, fold, unfold, shown }),
    [view, px, fitted, closer, further, fit, rounds, tell, open, fold, unfold],
  );
}
