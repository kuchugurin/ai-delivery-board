// Puts a page beside the board, asks the browser to print it, and takes it away again. On paper it is always light, and nothing else of the page goes there (OnPaper.module.css).
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './OnPaper.module.css';

/** `name`: the browser offers it as the name of the file. What is inside is seen on paper only. */
export function OnPaper({ name, onDone, children }: { readonly name: string; readonly onDone: () => void; readonly children: ReactNode }) {
  useEffect(() => {
    const [root, title] = [document.documentElement, document.title];
    const theme = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    document.title = name;
    addEventListener('afterprint', onDone, { once: true });
    const soon = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(soon);
      removeEventListener('afterprint', onDone);
      document.title = title;
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
    };
  }, [name, onDone]);
  return createPortal(
    // The class is not for looks alone: a sheet of styles nobody takes a name from is left out of the build, and the whole page would go to paper.
    <div data-paper="" className={styles.sheet}>
      {children}
    </div>,
    document.body,
  );
}
