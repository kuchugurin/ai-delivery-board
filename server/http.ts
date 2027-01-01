// Small HTTP parts shared by the API and the connector: reading a JSON body, answering with JSON, and the check that a
// request came to this computer by its own name.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';

export type Json = Record<string, unknown>;

const MAX_BODY = 1_000_000;
/** A body that is too large is read to its end and thrown away, or the refusal would never arrive; but not without a limit. */
const MAX_DRAIN = 50 * MAX_BODY;

export function send(res: ServerResponse, status: number, data: Json, headers: Record<string, string> = {}): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

export const error = (code: string, message: string): Json => ({ error: { code, message } });

/** Whoever counts the memory of all the requests together. `take` throws a Refusal when there is no room; after `free` nothing more is counted. */
export interface Room {
  take(bytes: number): void;
  free(): void;
}

export function readBody(req: IncomingMessage, room?: Room): Promise<Json> {
  const ctype = req.headers['content-type'] ?? '';
  if (!ctype.startsWith('application/json')) {
    return Promise.reject(new Refusal('content_type', t('The request body must be JSON (Content-Type: application/json).', 'Тело запроса - JSON (Content-Type: application/json).'), 415));
  }
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;
    const refuse = (e: unknown): void => {
      refused = true;
      chunks.length = 0;
      room?.free();
      reject(e as Error);
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_DRAIN) req.destroy();
      if (refused) return;
      if (size > MAX_BODY) return refuse(new Refusal('too_large', t('The request body is larger than 1 MB.', 'Тело запроса больше 1 МБ.'), 413));
      try {
        room?.take(chunk.length);
        chunks.push(chunk);
      } catch (e) {
        refuse(e);
      }
    });
    req.on('close', () => room?.free());
    req.on('end', () => {
      room?.free();
      let text: string;
      try {
        // Strictly UTF-8: a lenient read would silently turn foreign bytes into U+FFFD and write them to the board. curl
        // in a Windows console does that when it passes non-Latin arguments in the ANSI code page.
        text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      } catch {
        reject(new Refusal('bad_encoding', t('The request body is not UTF-8. Send JSON in UTF-8 (curl: --data-binary @file.json).', 'Тело запроса - не UTF-8. Отправьте JSON в UTF-8 (curl: --data-binary @file.json).'), 400));
        return;
      }
      try {
        const data: unknown = text.trim() === '' ? {} : JSON.parse(text);
        if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error('not an object');
        resolveBody(data as Json);
      } catch {
        reject(new Refusal('bad_json', t('The request body must be a JSON object.', 'Тело запроса - JSON-объект.'), 400));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Whether a browser sent this. A read from the page carries no Origin, but browsers add Sec-Fetch-Site and call themselves
 * Mozilla. So does Windows PowerShell, which agents use, and it is not a browser. Whoever hides this is a program, and a
 * program under this account can open the board file anyway.
 */
export function fromBrowser(req: IncomingMessage): boolean {
  const name = req.headers['user-agent'] ?? '';
  return req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined || (name.startsWith('Mozilla/') && !name.includes('PowerShell'));
}

/** Whether Host is this server's own address (DNS rebinding) and Origin, if any, its own page. */
export function localOnly(req: IncomingMessage): { host: boolean; origin: boolean } {
  const port = req.socket.localPort;
  const host = req.headers.host ?? '';
  const origin = req.headers.origin;
  return {
    host: host === `127.0.0.1:${port}` || host === `localhost:${port}`,
    origin: origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`,
  };
}
