// What the toolbar and the timeline under it share: the scale, what can be taken back, the legend, the full screen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useActs } from './useActs';
import type { Acts } from './useActs';
import { useTimeScale } from './useTimeScale';
import type { TimeScale } from './useTimeScale';

export interface Desk {
  readonly scale: TimeScale;
  readonly acts: Acts;
  readonly legend: boolean;
  readonly showLegend: (on: boolean) => void;
  /** All the projects are on the scale, and not this one. What is searched for among them is not what is searched for on the board. */
  readonly across: boolean;
  readonly showAcross: (on: boolean) => void;
  readonly finding: string;
  readonly find: (words: string) => void;
  readonly full: boolean;
  readonly toggleFull: () => void;
}

/**
 * Only the timeline is left on the page, and the browser is asked for the whole screen. It may refuse, in a window inside another page for one: then the timeline still takes all of the
 * window. The whole page goes full screen and not a part of it, or the menus and windows that lie at the end of it would not be seen.
 */
function useFull(): readonly [boolean, () => void] {
  const [full, setFull] = useState(false);
  const isReal = useRef(false);
  useEffect(() => {
    const look = () => {
      const is = document.fullscreenElement !== null;
      // Esc leaves it by the hand of the browser.
      if (!is && isReal.current) setFull(false);
      isReal.current = is;
    };
    document.addEventListener('fullscreenchange', look);
    return () => document.removeEventListener('fullscreenchange', look);
  }, []);
  const toggle = useCallback(() => {
    const next = !full;
    setFull(next);
    if (next) void document.body.requestFullscreen?.().catch(() => undefined);
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, [full]);
  return [full, toggle];
}

export function useDesk(): Desk {
  const [scale, acts] = [useTimeScale(), useActs()];
  const [legend, showLegend] = useState(false);
  const [across, setAcross] = useState(false);
  const [finding, find] = useState('');
  const [full, toggleFull] = useFull();
  const { home } = scale;
  const showAcross = useCallback(
    (on: boolean) => {
      setAcross(on);
      find('');
      // The days of the one are not those of the other.
      home();
    },
    [home],
  );
  return useMemo(() => ({ scale, acts, legend, showLegend, across, showAcross, finding, find, full, toggleFull }), [scale, acts, legend, across, showAcross, finding, full, toggleFull]);
}

/** A key that is typed into something, or pressed in a window or a menu, is not for the page under it. */
const ELSEWHERE = 'input, textarea, select, [contenteditable="true"], [role="spinbutton"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-timeline-bar]';
/** The keys of the timeline, by their place on the keyboard: they are the same in every language. */
export function useDeskKeys({ acts, across, full, toggleFull, legend, showLegend }: Desk): void {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !(e.target instanceof Element) || e.target.closest(ELSEWHERE) !== null || document.querySelector('[aria-modal="true"], [data-ctb="menu"]') !== null) return;
      const isCommand = e.ctrlKey || e.metaKey;
      if (isCommand && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) {
        // What was done to this project is not seen among all of them.
        if (across) return;
        e.preventDefault();
        void (e.shiftKey || e.code === 'KeyY' ? acts.redo() : acts.undo());
      } else if (e.code === 'KeyF' && !isCommand && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        toggleFull();
      } else if (e.key === 'Escape' && legend) showLegend(false);
      else if (e.key === 'Escape' && full) toggleFull();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [acts, across, full, toggleFull, legend, showLegend]);
}
