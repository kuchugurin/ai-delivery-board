// The board API lives INSIDE the Vite server, in `npm run dev` and in `npm start` (vite preview): the same origin, no proxy
// and no second process.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { BOARD_FILE } from '../src/domain/board.ts';
import { PRODUCT } from '../src/product.ts';
import { createApiHandler } from './api.ts';
import { Claims } from './claims.ts';
import { Copies, defaultCopiesDir } from './copies.ts';
import { BoardDb, defaultDbPath } from './db.ts';
import { Sessions } from './session.ts';
import { SignInMethods, defaultSignInPath } from './sign-in.ts';
import { Store } from './store.ts';

export interface KanbanApiOptions {
  /** Root of the project folders. KANBAN_PROJECTS_ROOT or the folder above this one by default. */
  readonly projectsRoot?: string;
}

/** npm calls the window after itself, and the human has to find the sign-in code in it. */
function nameWindow(name: string): void {
  if (process.platform === 'win32') process.title = name;
  else if (process.stdout.isTTY) process.stdout.write(`\x1b]0;${name}\x07`);
}

export function kanbanApiPlugin(options: KanbanApiOptions = {}): Plugin {
  const root = options.projectsRoot ?? process.env.KANBAN_PROJECTS_ROOT ?? resolve(process.cwd(), '..');
  const store = new Store(root, new BoardDb(defaultDbPath()), new Copies(defaultCopiesDir(defaultDbPath())));
  const sessions = new Sessions({ announce: (code) => console.log(`\n  Sign-in code / код входа: ${code}\n`) });
  const signIn = new SignInMethods(defaultSignInPath(), { say: (what) => console.log(`  Sign-in settings: ${what}`) });
  // The demo and the real board run from one folder but on different roots: each keeps its own file.
  const mark = createHash('sha256').update(store.root).digest('hex').slice(0, 8);
  const handler = createApiHandler(store, { sessions, signIn, claims: new Claims(resolve(process.cwd(), '.cache', `claims-${mark}.json`)) });
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  const announce = (server: ViteDevServer | PreviewServer) => () => {
    nameWindow(PRODUCT);
    const at = server.httpServer?.address();
    // By name, not by number: browsers offer the PIN, the finger and the face only to a site with a name.
    console.log(`  ${PRODUCT} ${version}  ·  open http://localhost:${typeof at === 'object' && at !== null ? at.port : ''}`);
    console.log(`  Projects: ${store.root}  ·  board file: <project>/${BOARD_FILE}`);
    sessions.issue();
    try {
      store.copy();
    } catch (e) {
      console.warn(`  No copies were made: ${(e as Error).message}`);
    }
  };
  return {
    name: 'kanban-api',
    configureServer(server) {
      server.middlewares.use(handler);
      server.httpServer?.once('listening', announce(server));
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
      server.httpServer?.once('listening', announce(server));
    },
  };
}
