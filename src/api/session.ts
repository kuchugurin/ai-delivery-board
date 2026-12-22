// The session of the signed-in human, on the page side. The token lives in localStorage, which is bound to the port;
// a cookie would be sent to every server on 127.0.0.1 (see server/session.ts).
export const SESSION_KEY = 'kanban-session';
const EVENT = 'kanban-sign-in-required';

export function sessionToken(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function keepSession(token: string | null): void {
  try {
    if (token === null) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, token);
  } catch {
    /* without storage the server does not know the page, and it stays closed */
  }
}

/** The server refused because the session is over: the page asks to sign in. */
export const askToSignIn = (): void => void window.dispatchEvent(new Event(EVENT));

export function onSignInRequired(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
