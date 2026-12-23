// Shared by the tests: who is asking, and a board page with a signed-in human.
import { request } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import { AGENT_GATE, HUMAN_GATE } from '../src/domain/board';
import { Sessions } from '../server/session';

export { AGENT_GATE as AGENT, HUMAN_GATE as HUMAN };
/** What an agent says when it hands over a large card with sensitive data. */
export const REPORT = { solution: 'One nightly job, since the queue is not needed', review: 'Read by another session: 2 findings, both fixed', risks: 'The email could stay: the job deletes it' };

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
        // Git in a test blocks this process for seconds. Meanwhile the server closes a connection it had kept open, and the next
        // request on it is lost: ECONNRESET. So every request has its own, but like a browser it does not ask to close it.
        agent: false,
        method,
        path,
        headers: {
          Host: `127.0.0.1:${port}`,
          Connection: 'keep-alive',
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
