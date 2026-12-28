// How much waits for the person, on the tab of the browser: it is seen without opening the page. On a board of its own it is the number of that board; a
// server writes the number of all the projects.
import { useEffect } from 'react';

const NAME = 'OnMyOK';

export const tabTitle = (waiting: number): string => (waiting === 0 ? NAME : `(${waiting}) ${NAME}`);

/** `null`: not known yet, or somebody else writes it. */
export function useTabNumber(waiting: number | null): void {
  useEffect(() => {
    if (waiting === null) return undefined;
    document.title = tabTitle(waiting);
    // Whoever signs out leaves no number behind.
    return () => void (document.title = NAME);
  }, [waiting]);
}
