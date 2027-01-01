// The board as one handler of requests, for whoever listens: the Vite server in a clone, node:http in the npm package.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BOARD_FILE } from '../src/domain/board.ts';
import { PRODUCT } from '../src/product.ts';
import { createApiHandler } from './api.ts';
import { Claims } from './claims.ts';
import { Copies, defaultCopiesDir } from './copies.ts';
import { BoardDb, defaultDbPath } from './db.ts';
import { fromClone } from './first-steps.ts';
import type { Started } from './first-steps.ts';
import { home, shipped } from './home.ts';
import { Sessions } from './session.ts';
import { SignInMethods, defaultSignInPath } from './sign-in.ts';
import { Store } from './store.ts';

/** Another site must not show the board inside its own page and collect clicks on it. */
export const PAGE_HEADERS = { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" };

/**
 * The built page needs nothing but its own files, and the browser is told so: if text of a card ever got into the page as code, it would not run and could
 * not send anything away. While the page is being developed Vite writes scripts into it, so there it has only the headers above. The two styles are what
 * react-aria writes by itself (how a touch scrolls), by their exact text.
 */
export const BUILT_PAGE_HEADERS = {
  ...PAGE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'sha256-38RhXrc7EdReTKsOm23ZPOCUgniTUUcjky8QOOrQx6o=' 'sha256-gYiS/BvZvRcK27JIXTuwhZ3hs2+VJ1X+2gUlE+farlg='; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
};

/** npm calls the window after itself, and the human has to find the sign-in code in it. */
function nameWindow(name: string): void {
  if (process.platform === 'win32') process.title = name;
  else if (process.stdout.isTTY) process.stdout.write(`\x1b]0;${name}\x07`);
}

export const version = (): string => (JSON.parse(readFileSync(shipped('package.json'), 'utf8')) as { version: string }).version;

/** `projectsRoot`: the folder with the projects. KANBAN_PROJECTS_ROOT or the folder above this one by default. `started`: by which commands; by default from a clone. */
export function createBoard(projectsRoot: string = process.env.KANBAN_PROJECTS_ROOT ?? resolve(process.cwd(), '..'), started?: Started) {
  const store = new Store(projectsRoot, new BoardDb(defaultDbPath()), new Copies(defaultCopiesDir(defaultDbPath())));
  const sessions = new Sessions({ announce: (code) => console.log(`\n  Sign-in code / код входа: ${code}\n`) });
  const signIn = new SignInMethods(defaultSignInPath(), { say: (what) => console.log(`  Sign-in settings: ${what}`) });
  // The demo and the real board run from one folder but on different roots: each keeps its own file.
  const mark = createHash('sha256').update(store.root).digest('hex').slice(0, 8);
  return {
    handler: createApiHandler(store, { sessions, signIn, claims: new Claims(home('.cache', `claims-${mark}.json`)), started: started ?? fromClone(process.cwd(), store.root) }),
    /** Called once the port is open: what the human needs in the terminal, and the copies of the day. */
    announce(port: number | string): void {
      nameWindow(PRODUCT);
      // By name, not by number: browsers offer the PIN, the finger and the face only to a site with a name.
      console.log(`  ${PRODUCT} ${version()}  ·  open http://localhost:${port}`);
      console.log(`  Projects: ${store.root}  ·  board file: <project>/${BOARD_FILE}`);
      sessions.issue();
      try {
        store.copy();
      } catch (e) {
        console.warn(`  No copies were made: ${(e as Error).message}`);
      }
    },
  };
}
