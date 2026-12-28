// What the board has refused, under the button that asked for it. The second half of a double press is no answer to words nobody has read yet.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useLock } from '../settle';
import card_ from '../Kanban.module.css';

export function useRefused(): { readonly press: ReturnType<typeof useLock>['press']; readonly error: ReactNode; readonly refuse: (words: string | null) => void } {
  const { press, lock } = useLock();
  const [refused, setRefused] = useState<string | null>(null);
  return {
    press,
    error:
      refused === null ? null : (
        <p className={card_.dialogError} role="alert" data-kanban-undecided="">
          {refused}
        </p>
      ),
    refuse: (words) => {
      setRefused(words);
      lock();
    },
  };
}
