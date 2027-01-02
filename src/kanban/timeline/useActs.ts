// What is done on the timeline by hand, one door for all of it: sent at once, and remembered with what takes it back (past.ts).
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Board, Milestone } from '../../domain/board';
import type { TimelineChange } from '../../domain/timeline';
import { t } from '../../i18n';
import { useKanban } from '../KanbanProvider';
import { backNow, backOf } from './past';
import type { Command, Done } from './past';

/** Further back nobody goes with a button. */
const KEPT = 50;

export interface Acts {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  /** All of it, one after another; a refusal is said on the page. `true`: it is written. */
  readonly act: (...commands: readonly Command[]) => Promise<boolean>;
  readonly change: (change: TimelineChange) => Promise<boolean>;
  /** A new milestone; its number, or `null` when it was refused. */
  readonly add: (title: string, due: string) => Promise<string | null>;
  /** Something a window has sent by itself: it is taken back like the rest. `was`: the board before it. */
  readonly remember: (was: Board, change: TimelineChange, made?: string) => void;
  /** Where the past stands now, and back to that place. */
  readonly mark: () => number;
  readonly backTo: (mark: number) => Promise<void>;
}

export function useActs(): Acts {
  const { board, today, changeTimeline, updateCard, moveCard, showNotice } = useKanban();
  const [past, setPast] = useState<{ readonly done: readonly Done[]; readonly undone: readonly Done[]; readonly n: number }>({ done: [], undone: [], n: 0 });
  // An act may be asked for by a hand that was put on the page many renders ago.
  const now = useRef({ board, today, past });
  now.current = { board, today, past };
  const keep = useCallback((next: typeof past) => {
    now.current = { ...now.current, past: next };
    setPast(next);
  }, []);

  /** `null`: refused, and the page has said so. */
  const send = useCallback(
    async (commands: readonly Command[]): Promise<{ readonly made: Milestone | undefined } | null> => {
      let made: Milestone | undefined;
      for (const c of commands) {
        const r: Awaited<ReturnType<typeof changeTimeline>> = c.kind === 'timeline' ? await changeTimeline(c.change) : c.kind === 'card' ? await updateCard(c.id, c.patch) : await moveCard(c.id, c.stage, c.before);
        if (!r.ok) {
          if (r.message) showNotice(r.message);
          return null;
        }
        if (c.kind === 'timeline' && c.change.do === 'add') made = r.milestone;
      }
      return { made };
    },
    [changeTimeline, updateCard, moveCard, showNotice],
  );

  /** What cannot be taken back leaves the past as it is: the button goes on to what was before it, and the board refuses what no longer fits. */
  const push = useCallback(
    (was: Board, go: readonly Command[], made: string | undefined) => {
      const backs = go.map((c) => backOf(was, c, now.current.today, made));
      const { done, n } = now.current.past;
      if (backs.some((b) => b === null)) return keep({ ...now.current.past, undone: [] });
      const back = backs.reverse().flatMap((b) => b ?? []);
      if (back.length > 0) keep({ done: [...done, { go, back }].slice(-KEPT), undone: [], n: n + 1 });
    },
    [keep],
  );
  const run = useCallback(
    async (commands: readonly Command[]) => {
      const was = now.current.board;
      if (was === null || commands.length === 0) return null;
      const r = await send(commands);
      if (r !== null) push(was, commands, r.made?.id);
      return r;
    },
    [send, push],
  );
  const act = useCallback(async (...commands: readonly Command[]) => (await run(commands)) !== null, [run]);
  const add = useCallback(async (title: string, due: string) => (await run([{ kind: 'timeline', change: { do: 'add', title, due } }]))?.made?.id ?? null, [run]);
  const change = useCallback((what: TimelineChange) => act({ kind: 'timeline', change: what }), [act]);
  const remember = useCallback((was: Board, what: TimelineChange, made?: string) => push(was, [{ kind: 'timeline', change: what }], made), [push]);

  // One press after another, however fast: the second takes back what was before the first.
  const line = useRef<Promise<void>>(Promise.resolve());
  const inLine = useCallback((what: () => Promise<void>) => (line.current = line.current.then(what)), []);
  const step = useCallback(async () => {
    const { done, undone, n } = now.current.past;
    const last = done.at(-1);
    if (last === undefined) return;
    // Refused, it is not offered again: somebody has gone on from there.
    keep({ done: done.slice(0, -1), undone, n: n - 1 });
    const { go, lost } = now.current.board === null ? { go: last.back, lost: [] } : backNow(now.current.board, last.back, now.current.today);
    if ((await send(go)) === null) return;
    keep({ ...now.current.past, undone: [...undone, last] });
    if (lost.length > 0) showNotice(t(`Days that are over were not planned again: ${lost.join(', ')}`, `Дни, которые уже прошли, не вернулись: ${lost.join(', ')}`));
  }, [keep, send, showNotice]);
  const undo = useCallback(() => inLine(step), [inLine, step]);
  const redo = useCallback(
    () =>
      inLine(async () => {
        const { done, undone, n } = now.current.past;
        const last = undone.at(-1);
        const was = now.current.board;
        if (last === undefined || was === null) return;
        keep({ done, undone: undone.slice(0, -1), n });
        const r = await send(last.go);
        if (r === null) return;
        // A milestone that is made again has another number, and what was done with the first one is about nobody.
        if (r.made !== undefined) push(was, last.go, r.made.id);
        else keep({ done: [...done, last], undone: now.current.past.undone, n: n + 1 });
      }),
    [inLine, keep, send, push],
  );
  const mark = useCallback(() => now.current.past.n, []);
  const backTo = useCallback(
    (at: number) =>
      inLine(async () => {
        while (now.current.past.n > at && now.current.past.done.length > 0) await step();
      }),
    [inLine, step],
  );
  const [canUndo, canRedo] = [past.done.length > 0, past.undone.length > 0];
  return useMemo(() => ({ canUndo, canRedo, undo, redo, act, change, add, remember, mark, backTo }), [canUndo, canRedo, undo, redo, act, change, add, remember, mark, backTo]);
}
