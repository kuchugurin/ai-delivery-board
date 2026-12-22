// Shared by the tests: who is asking, and a board page with a signed-in human.
import { request } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { ARTIFACTS } from '../src/domain/board';
import type { Gate } from '../src/domain/board';
import { Sessions } from '../server/session';

export const HUMAN: Gate = { actor: 'human', artifacts: ARTIFACTS.map((a) => a.file) };
export const AGENT: Gate = { actor: 'agent', artifacts: ARTIFACTS.map((a) => a.file) };

/** Sessions with one human already signed in. `codes` collects what the terminal would show. */
export function signedIn(now?: () => number) {
  const codes: string[] = [];
  const sessions = new Sessions({ announce: (c) => codes.push(c), ...(now ? { now } : {}) });
  sessions.issue();
  return { sessions, codes, token: sessions.signIn(codes[0]) };
}

export interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  // The tests read many shapes; the API contract itself is checked by contract.test.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

export function http(port: number, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...(data === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, data: (res.headers['content-type']?.includes('json') ? JSON.parse : String)(Buffer.concat(chunks).toString('utf8')) }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

export const asHuman = (port: number, token: string): Record<string, string> => ({ Origin: `http://127.0.0.1:${port}`, 'X-Kanban-Session': token });
