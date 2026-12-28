// What the first steps ask the board: the folders, and again and again whether the command has been run and the agent has come.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../api/client';
import type { FirstSteps, FoldersPayload } from '../api/client';

const LOOK_MS = 2_000;
const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The folders of the root. Read again when the person comes back to the page: a folder may have been made meanwhile. */
export function useFolders(signedIn: boolean): { readonly folders: FoldersPayload | null; readonly error: string | null; readonly again: () => void } {
  const [folders, setFolders] = useState<FoldersPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const again = useCallback(() => {
    api.folders().then(
      (data) => {
        setFolders(data);
        setError(null);
      },
      (e: unknown) => setError(said(e)),
    );
  }, []);
  useEffect(() => {
    if (!signedIn) return undefined;
    again();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [again, signedIn]);
  return { folders, error, again };
}

export interface Seen {
  /** What the board knows of the project by now; `null` until the first answer. */
  readonly facts: FirstSteps | null;
  /** Why it does not answer any more: what is on the page may be old. */
  readonly trouble: string | null;
}
const NOTHING: Seen = { facts: null, trouble: null };

/** A page out of sight does not ask, nor does a covered one. `onGone`: there is no such folder any more. */
export function useFirstSteps(project: string | null, signedIn: boolean, onGone: () => void): Seen {
  const [seen, setSeen] = useState<Seen & { readonly project: string | null }>({ ...NOTHING, project: null });
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    if (project === null || !signedIn) return undefined;
    let over = false;
    let timer = 0;
    let failed = 0;
    const look = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') return;
      api
        .firstSteps(project)
        .then(
          ({ first_steps: facts }) => {
            failed = 0;
            if (!over) setSeen({ project, facts, trouble: null });
          },
          (e: unknown) => {
            if (over) return;
            if (e instanceof ApiError && e.code === 'tenant_not_found') return gone.current();
            // Once may be a restart of the board. Twice is said.
            failed += 1;
            if (failed > 1) setSeen((was) => ({ project, facts: was.project === project ? was.facts : null, trouble: said(e) }));
          },
        )
        .finally(() => {
          if (!over) timer = window.setTimeout(look, LOOK_MS);
        });
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      over = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [project, signedIn]);
  return seen.project === project ? seen : NOTHING;
}
