// What was typed for an agent and not sent yet. One key closes a window or a page, and one press opens another card: the words wait where they were typed, as
// long as the tab lives. They are kept nowhere else.
import { useState } from 'react';

const TYPED = new Map<string, string>();

/** `about`: the question or the hand-over the words answer. They come back there and nowhere else. */
export function useTyped(about: string): readonly [text: string, type: (text: string) => void] {
  const [text, setText] = useState(() => TYPED.get(about) ?? '');
  const type = (next: string) => {
    if (next === '') TYPED.delete(about);
    else TYPED.set(about, next);
    setText(next);
  };
  return [text, type];
}
