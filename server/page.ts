// The built page, for the board that runs without Vite. All files are read once at the start and served by their exact address,
// so no address can lead to anything else on the disk.

import { readFileSync, readdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { BUILT_PAGE_HEADERS } from './start.ts';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function createPage(dir: string) {
  const files = new Map<string, { readonly type: string; readonly body: Buffer }>();
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const type = TYPES[extname(name)];
    if (type) files.set(`/${name.replaceAll('\\', '/')}`, { type, body: readFileSync(join(dir, name)) });
  }
  const start = files.get('/index.html');
  if (!start) throw new Error(`The page is not built: there is no index.html in ${dir}.`);
  files.set('/', start);

  return (req: IncomingMessage, res: ServerResponse): void => {
    const path = new URL(req.url ?? '/', 'http://local').pathname;
    const file = files.get(path);
    const headers = { ...BUILT_PAGE_HEADERS, 'X-Content-Type-Options': 'nosniff' };
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(file ? 405 : 404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end(file ? 'Read only' : 'Not found');
      return;
    }
    // Names in assets/ carry a hash of what is inside; the page itself is asked for again, or an update would not be seen.
    res.writeHead(200, { ...headers, 'Content-Type': file.type, 'Content-Length': file.body.length, 'Cache-Control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  };
}
