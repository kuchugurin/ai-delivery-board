// What was decided on the page "Waiting for you". It is kept beside the page and not in it, as long as the tab lives: the answer of the board may come when
// the page is closed already, and what nobody has told the agent yet has to be found again.
import { useEffect, useMemo, useState } from 'react';
import type { Unheard } from '../../domain/waiting';
import { asHeard } from './lines';
import type { Decided, SetApart } from './lines';

const NONE: readonly Decided[] = [];
const KEPT = new Map<string, readonly Decided[]>();
const NOTHING: SetApart = new Map();
const APART = new Map<string, SetApart>();
const readers = new Set<() => void>();

/** `of`: whose list it is. The newest first. */
export const keptOf = (of: string): readonly Decided[] => KEPT.get(of) ?? NONE;

export function keep(of: string, change: (was: readonly Decided[]) => readonly Decided[]): void {
  KEPT.set(of, change(keptOf(of)));
  readers.forEach((read) => read());
}

/** The cards that the person does not accept together with the others, by the keys of their lines: kept as long, and drawn at once. */
export const apartIn = (of: string): SetApart => APART.get(of) ?? NOTHING;
export function setApart(of: string, more: SetApart): void {
  if (more.size === 0) return;
  APART.set(of, new Map([...apartIn(of), ...more]));
  readers.forEach((read) => read());
}
export function useApart(of: string): SetApart {
  const [apart, set] = useState(() => apartIn(of));
  useEffect(() => {
    const read = () => set(apartIn(of));
    read();
    readers.add(read);
    return () => void readers.delete(read);
  }, [of]);
  return apart;
}

/** Drawn together with whatever else changes in the same moment, such as the line that opens next. `unheard`: what no agent knows of yet (lines.ts). */
export function useKept(of: string, unheard: readonly Unheard[] | null, asOf = Infinity): readonly Decided[] {
  const [kept, setKept] = useState(() => keptOf(of));
  useEffect(() => {
    const read = () => setKept(keptOf(of));
    read();
    readers.add(read);
    return () => void readers.delete(read);
  }, [of]);
  return useMemo(() => asHeard(kept, unheard, asOf), [asOf, kept, unheard]);
}
