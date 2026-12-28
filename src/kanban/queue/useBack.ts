// On a phone a line lies over the list, and "back" leads from it to the list, not out of the page. The line is written into the history under the same
// address: so it is the same on a server, where the page has an address of its own, and on a board on this computer, where it has none.
import { useEffect, useRef } from 'react';

const LINE = 'queue-line';
/** The line this place in the history stands for, by its key. */
export function lineHere(): string | null {
  const line = (window.history.state as Readonly<Record<string, unknown>> | null)?.[LINE];
  return typeof line === 'string' ? line : null;
}

export interface Back {
  /** A line is opened over the list, or takes the place of the one that was open. */
  readonly enter: (line: string, over: boolean) => void;
  /** To the list, by the history. `false`: the line was not opened from the list, and there is nothing to go back to. */
  readonly leave: () => boolean;
}

/** `onCome`: the person has gone back or forward, and this line is to be seen there; `null`: the list. A phone is turned with a line open, so it is listened to in both layouts. */
export function useBack(onCome: (line: string | null) => void): Back {
  const come = useRef(onCome);
  come.current = onCome;
  /** The browser takes its time, and a second press would lead out of the page. */
  const leaving = useRef(false);
  /** The line of the place in the history where the page is now. */
  const here = useRef(lineHere());
  useEffect(() => {
    const onPop = () => {
      const was = here.current;
      here.current = lineHere();
      leaving.current = false;
      // From one page to another, and not between the list and its lines.
      if (was !== null || here.current !== null) come.current(here.current);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // The page was closed under the same address: what is seen here is not a line any more.
  useEffect(
    () => () => {
      if (lineHere() !== null) window.history.replaceState(null, '');
    },
    [],
  );
  const back = useRef<Back>({
    enter: (line, over) => {
      if (over) window.history.pushState({ [LINE]: line }, '');
      else if (lineHere() !== null) window.history.replaceState({ [LINE]: line }, '');
      here.current = lineHere();
    },
    leave: () => {
      if (lineHere() === null) return false;
      if (!leaving.current) window.history.back();
      leaving.current = true;
      return true;
    },
  });
  return back.current;
}
