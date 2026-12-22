// Who is a human. The Origin header proves nothing: any script can send it. So the human signs in on the page with a
// one-time code that the server prints to ITS TERMINAL, or in a way switched on after that (sign-in.ts), and the page then sends
// the session token with every write.
//
// THREATS AND ANSWERS
//   - a script forges Origin: without a session it is refused (401), and without Origin it is an agent;
//   - guessing the code: 39 bits, five attempts, then a new code and a minute of silence;
//   - replaying the code: it works once, and the next one is printed;
//   - another local server steals the session: the token is NOT a cookie (cookies ignore the port, so every server on
//     127.0.0.1 would receive it). It lives in the page's localStorage, which is bound to the port, and travels in a header;
//   - a project file opens in a tab of its own, and a tab sends no headers. For that alone there is a cookie with another key:
//     it opens project files and nothing else. A server that receives it runs on this computer and can read them itself;
//   - tokens on disk: there are none. Only hashes are kept, in memory, and a restart signs everyone out.
//
// WHAT IT DOES NOT STOP: a process running under the same OS account that reads this terminal or the browser profile, or
// edits board/tasks.json directly. See SECURITY.md. Start the board yourself, not through an agent.

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { t } from '../src/i18n/index.ts';
import { Refusal } from '../src/domain/board.ts';

// No 0/O, 1/I/L, U: the code is read off one screen and typed on another. 30 characters, 8 of them: about 39 bits.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;
export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

const digest = (s: string) => createHash('sha256').update(s).digest();
const normalise = (code: string) => code.toUpperCase().replace(/[^0-9A-Z]/g, '');

export interface SessionOptions {
  /** Shows a fresh code to whoever watches the terminal. */
  readonly announce: (code: string) => void;
  readonly now?: () => number;
}

export class Sessions {
  private code = Buffer.alloc(0);
  private failures = 0;
  private lockedUntil = 0;
  private readonly tokens = new Map<string, { readonly until: number; readonly way: string; readonly files: string }>();
  private readonly now: () => number;
  private readonly options: SessionOptions;

  constructor(options: SessionOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  /** Make a new code and print it. The previous one stops working. */
  issue(): void {
    const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    this.code = digest(code);
    this.failures = 0;
    this.options.announce(`${code.slice(0, 4)}-${code.slice(4)}`);
  }

  signIn(raw: unknown): string {
    if (this.now() < this.lockedUntil) {
      throw new Refusal('sign_in_locked', t('Too many attempts. Wait a minute and use the new code from the terminal.', 'Слишком много попыток. Подождите минуту и возьмите новый код из терминала.'), 429);
    }
    const given = digest(normalise(typeof raw === 'string' ? raw : ''));
    if (this.code.length === 0 || !timingSafeEqual(given, this.code)) {
      this.failures += 1;
      if (this.failures >= MAX_FAILURES) {
        this.lockedUntil = this.now() + LOCK_MS;
        this.issue();
      }
      throw new Refusal('wrong_code', t('The code does not match. It is in the terminal where the board was started.', 'Код не подошёл. Он в терминале, где запущена доска.'), 401);
    }
    this.issue();
    return this.open('code');
  }

  /** A session for a human who has just proved it. `way`: how, so that a way that is no longer trusted takes its sessions along. */
  open(way: string): string {
    const token = randomBytes(32).toString('base64url');
    this.tokens.set(digest(token).toString('hex'), { until: this.now() + SESSION_MS, way, files: digest(this.filesKey(token)).toString('hex') });
    return token;
  }

  valid(token: string | undefined): boolean {
    if (!token) return false;
    const key = digest(token).toString('hex');
    const until = this.tokens.get(key)?.until;
    if (until === undefined) return false;
    if (until > this.now()) return true;
    this.tokens.delete(key);
    return false;
  }

  /** The key a tab with a project file shows instead of the token. It is made from the token, but does not lead back to it. */
  filesKey(token: string): string {
    return digest(`files:${token}`).toString('base64url');
  }

  validFilesKey(key: string | undefined): boolean {
    if (!key) return false;
    const hash = digest(key).toString('hex');
    return [...this.tokens.values()].some((s) => s.files === hash && s.until > this.now());
  }

  /** End every session opened this way, except the one that asks for it. */
  end(way: string, except: string | undefined): void {
    const own = except ? digest(except).toString('hex') : null;
    for (const [key, session] of this.tokens) if (session.way === way && key !== own) this.tokens.delete(key);
  }

  signOut(token: string | undefined): void {
    if (token) this.tokens.delete(digest(token).toString('hex'));
  }
}
