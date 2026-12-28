// The next card opens in the place of the last one, buttons and all, and the second half of a double press would decide about a card nobody has seen. So what
// has just come takes no press for a moment, nor does a button that was refused with words nobody has read yet. The page scrolls, and the focus stays where
// it was put.
import { useRef } from 'react';
import type { KeyboardEvent, SyntheticEvent } from 'react';

/** Longer than a double press of a slow hand, shorter than reading a title. */
const SETTLES_MS = 800;

const stop = (e: SyntheticEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

/** Space is a press on a button and a letter in a text. */
const isPress = ({ key, target }: KeyboardEvent): boolean => key === 'Enter' || (key === ' ' && (target as Element).closest('textarea, input:not([type="radio"], [type="checkbox"])') === null);

interface Lock {
  /** For the element: what is pressed inside it goes through these first. */
  readonly press: {
    readonly onPointerDownCapture: (e: SyntheticEvent) => void;
    readonly onMouseDownCapture: (e: SyntheticEvent) => void;
    readonly onClickCapture: (e: SyntheticEvent) => void;
    readonly onKeyDownCapture: (e: KeyboardEvent) => void;
  };
  /** From now on it takes no press for a moment. */
  readonly lock: () => void;
}

/** Open until it is locked. `only`: just what matches it is, the rest is pressed at once. */
export function useLock(only?: string, from = -Infinity): Lock {
  const since = useRef(from);
  /** The press began too early: it does not count, however long it lasts. */
  const early = useRef(false);
  const isEarly = ({ target }: SyntheticEvent) => Date.now() - since.current < SETTLES_MS && (only === undefined || (target as Element).closest(only) !== null);
  return {
    press: {
      onPointerDownCapture: (e) => {
        early.current = isEarly(e);
        if (early.current) e.stopPropagation(); // not prevented: a finger may begin to scroll here
      },
      onMouseDownCapture: (e) => {
        if (early.current) stop(e);
      },
      onClickCapture: (e) => {
        if (early.current || isEarly(e)) stop(e);
        early.current = false;
      },
      onKeyDownCapture: (e) => {
        if (isPress(e) && isEarly(e)) stop(e);
      },
    },
    lock: () => {
      since.current = Date.now();
    },
  };
}

/** For the element that has just come: it is locked from the start. */
export const useSettle = (only?: string): Lock['press'] => useLock(only, Date.now()).press;
