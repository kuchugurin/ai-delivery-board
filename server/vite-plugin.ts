// The board API lives INSIDE the Vite server, in `npm run dev` and in `npm start` (vite preview): the same origin, no proxy
// and no second process.

import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { createBoard } from './start.ts';

export function kanbanApiPlugin(): Plugin {
  const board = createBoard();
  const attach = (server: ViteDevServer | PreviewServer) => {
    server.middlewares.use(board.handler);
    server.httpServer?.once('listening', () => {
      const at = server.httpServer?.address();
      board.announce(typeof at === 'object' && at !== null ? at.port : '');
    });
  };
  return { name: 'kanban-api', configureServer: attach, configurePreviewServer: attach };
}
