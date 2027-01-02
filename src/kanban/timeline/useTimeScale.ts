// What the person has chosen to see of the timeline: how close it is looked at, which of its days are in the window, what is unfolded. The control stands in the toolbar
// and the scale under it, so both are given the same state; it lives as long as the project is open.
import { useCallback, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { toggled } from '../view';
import type { View } from './scale';

/** What is on the screen now. Only the scale itself knows how wide it is. */
export interface Seen extends View {
  /** Pixels a day: further and closer than these it does not go. */
  readonly least: number;
  readonly most: number;
  /** How many days are in the window. */
  readonly days: number;
  readonly today: number;
}

const STEP = 1.5;

export interface TimeScale {
  /** 'home': today at a fifth of the window; 'whole': all the milestones in it. */
  readonly view: View | 'home' | 'whole';
  /** There is a scale on the screen. */
  readonly isSeen: boolean;
  readonly furthest: boolean;
  readonly closest: boolean;
  readonly closer: () => void;
  readonly further: () => void;
  /** So many times closer, and the day counted from 1970 stays where it is. */
  readonly zoom: (times: number, day?: number) => void;
  readonly home: () => void;
  readonly whole: () => void;
  /** How many times a view of the whole was asked for: the scale chooses its days anew. */
  readonly rounds: number;
  readonly show: (view: View | 'home' | 'whole') => void;
  /** The scale says what is on the screen. */
  readonly tell: (seen: Seen | null) => void;
  /** Milestones and other rows that are unfolded; `null`: nothing has been chosen yet. */
  readonly open: ReadonlySet<string> | null;
  readonly fold: (row: string) => void;
  readonly unfold: (rows: readonly string[]) => void;
  /** Folds all there is, or brings back what was unfolded before; `going`: the milestones that go on. */
  readonly foldAll: (going: readonly string[]) => void;
  /** The last milestone that was asked for and shown (askedMilestone in KanbanProvider). */
  readonly shown: MutableRefObject<number>;
}

interface Ends {
  readonly isSeen: boolean;
  readonly furthest: boolean;
  readonly closest: boolean;
}
type Rows = Pick<ReadonlySet<string>, 'has'>;
/** No card of these milestones is shown. One that is reached or removed may still be among the unfolded rows, and does not count. */
export const isAllFolded = (open: Rows | null, going: readonly string[]): boolean => !going.some((id) => open?.has(id));
/** What was unfolded before comes back beside what the person has opened since; with nothing to bring back, all the milestones are unfolded. */
export const unfoldedAgain = (open: ReadonlySet<string> | null, kept: ReadonlySet<string>, going: readonly string[]): ReadonlySet<string> => new Set([...(open ?? []), ...(isAllFolded(kept, going) ? going : kept)]);
const NOTHING: Ends = { isSeen: false, furthest: true, closest: true };
const endsOf = (seen: Seen | null): Ends => (seen === null ? NOTHING : { isSeen: true, furthest: seen.px <= seen.least * 1.001, closest: seen.px >= seen.most * 0.999 });

export function useTimeScale(): TimeScale {
  const [view, show] = useState<View | 'home' | 'whole'>('home');
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  const [rounds, setRounds] = useState(0);
  const [{ isSeen, furthest, closest }, setEnds] = useState(NOTHING);
  const seen = useRef<Seen | null>(null);
  const shown = useRef(0);
  const fold = useCallback((row: string) => setOpen((was) => toggled(was ?? new Set(), row)), []);
  const unfold = useCallback((rows: readonly string[]) => setOpen((was) => new Set([...(was ?? []), ...rows])), []);
  const kept = useRef<ReadonlySet<string>>(new Set());
  const foldAll = useCallback(
    (going: readonly string[]) => {
      if (isAllFolded(open, going)) return setOpen(unfoldedAgain(open, kept.current, going));
      kept.current = open ?? new Set();
      setOpen(new Set());
    },
    [open],
  );
  const tell = useCallback((next: Seen | null) => {
    seen.current = next;
    const ends = endsOf(next);
    setEnds((was) => (was.isSeen === ends.isSeen && was.furthest === ends.furthest && was.closest === ends.closest ? was : ends));
  }, []);
  const zoom = useCallback((times: number, day?: number) => {
    const now = seen.current;
    if (now === null) return;
    const px = Math.min(now.most, Math.max(now.least, now.px * times));
    if (px === now.px) return;
    // Today keeps its place while it is in the window; otherwise the middle does.
    const still = day ?? (now.today > now.left && now.today < now.left + now.days ? now.today : now.left + now.days / 2);
    const next = { px, left: still - ((still - now.left) * now.px) / px };
    // The wheel turns faster than the page is drawn: the next step goes on from this one.
    seen.current = { ...now, ...next, days: (now.days * now.px) / px };
    show(next);
  }, []);
  const closer = useCallback(() => zoom(STEP), [zoom]);
  const further = useCallback(() => zoom(1 / STEP), [zoom]);
  const anew = useCallback((next: 'home' | 'whole') => {
    show(next);
    setRounds((n) => n + 1);
  }, []);
  const home = useCallback(() => anew('home'), [anew]);
  const whole = useCallback(() => anew('whole'), [anew]);
  return useMemo(
    () => ({ view, isSeen, furthest, closest, closer, further, zoom, home, whole, rounds, show, tell, open, fold, unfold, foldAll, shown }),
    [view, isSeen, furthest, closest, closer, further, zoom, home, whole, rounds, tell, open, fold, unfold, foldAll],
  );
}
