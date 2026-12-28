// The dates of all the projects, while somebody looks at them: read when the scale is opened, when the person comes back to the page, and once a minute.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { DatesPayload } from '../../api/client';

const EVERY = 60_000;

export interface AllDates {
  /** `null`: not known yet. */
  readonly data: DatesPayload | null;
  readonly trouble: string | null;
  readonly load: () => void;
}

export function useAcross(): AllDates {
  const [data, setData] = useState<DatesPayload | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const last = useRef({ n: 0, at: 0 });
  const load = useCallback(() => {
    const n = last.current.n + 1;
    last.current = { n, at: Date.now() };
    // An earlier answer that comes later is an older one.
    const isLast = () => n === last.current.n;
    api.dates().then(
      (next) => {
        if (!isLast()) return;
        setData(next);
        setTrouble(null);
      },
      (e: unknown) => (isLast() ? setTrouble(e instanceof Error ? e.message : String(e)) : undefined),
    );
  }, []);
  useEffect(() => {
    load();
    const isSeen = () => document.visibilityState === 'visible';
    const onReturn = () => (isSeen() && Date.now() - last.current.at > 1000 ? load() : undefined);
    const timer = window.setInterval(() => (isSeen() ? load() : undefined), EVERY);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      last.current = { n: last.current.n + 1, at: 0 };
      window.clearInterval(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [load]);
  return { data, trouble, load };
}
