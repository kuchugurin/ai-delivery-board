// Whether the human is signed in, and what the page shows until then. Without a session the server gives a browser nothing.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { SESSION_KEY, keepSession, onSignInRequired, sessionToken } from '../api/session';

/**
 * `out`: nobody has signed in on this page yet, so there is only the sign-in. `locked`: the session ended while the page was
 * open; a cover hides everything, and what was being typed is still there after signing in again.
 */
export type SessionState = 'checking' | 'out' | 'in' | 'locked';

const ended = (s: SessionState): SessionState => (s === 'in' || s === 'locked' ? 'locked' : 'out');

export function useSession() {
  const [state, setState] = useState<SessionState>('checking');
  useEffect(() => {
    const check = () => {
      const asked = sessionToken();
      api.session().then(
        (r) => {
          // Another tab has signed in meanwhile: its own event brings a new check.
          if (sessionToken() !== asked) return;
          if (!r.signed_in) keepSession(null);
          setState(r.signed_in ? 'in' : ended);
        },
        () => setState((s) => (s === 'checking' ? 'out' : s)),
      );
    };
    check();
    // One browser, one human: signing in or out in one tab does the same in the others.
    const elsewhere = (e: StorageEvent) => {
      if (e.key !== SESSION_KEY && e.key !== null) return;
      if (sessionToken() === null) setState(ended);
      else check();
    };
    window.addEventListener('storage', elsewhere);
    const forget = onSignInRequired(() => setState(ended));
    return () => {
      window.removeEventListener('storage', elsewhere);
      forget();
    };
  }, []);

  const signedIn = useCallback((token: string) => {
    keepSession(token);
    setState('in');
  }, []);
  const signOut = useCallback(() => {
    if (sessionToken() !== null) void api.signOut().catch(() => undefined);
    keepSession(null);
    setState(ended);
  }, []);
  return { state, signedIn, signOut };
}
