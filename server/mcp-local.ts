// The connector of the board on this computer: /mcp/<project>. An agent's config needs one address and nothing to install: no path,
// no key, so it can be committed. The address binds the agent to one project.
//
// WHO IS WRITING: always an agent. A request with Origin comes from a browser and is refused, whatever the Origin is; a
// human session is not looked at here.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import type { Claims } from './claims.ts';
import type { Callers } from './first-steps.ts';
import { localOnly } from './http.ts';
import { CODE, broke, converse, fail } from './mcp.ts';
import { callTool } from './mcp-tools.ts';
import type { Pulls } from './pulls.ts';
import type { Store } from './store.ts';
import { localDesk } from './write.ts';

const ROUTE = /^\/mcp\/([^/]+)$/;

interface Services {
  readonly claims: Claims;
  readonly pulls: Pulls;
  readonly callers: Callers;
  readonly economicsConfig?: string;
}

export async function handleMcp(store: Store, services: Services, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  try {
    if (!localOnly(req).host) return fail(res, 403, CODE.request, t('The board answers only on 127.0.0.1.', 'Доска отвечает только на 127.0.0.1.'));
    if (req.headers.origin !== undefined) return fail(res, 403, CODE.request, t('This address is for agents, not for a page in a browser.', 'Этот адрес - для агентов, а не для страницы в браузере.'));
    const route = ROUTE.exec(url.pathname);
    if (!route) return fail(res, 404, CODE.request, t('The address is /mcp/<project>.', 'Адрес - /mcp/<проект>.'));
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return fail(res, 405, CODE.request, t('Only POST is supported.', 'Поддерживается только POST.'));
    }
    const tenant = decodeURIComponent(route[1] as string);
    const dir = store.projectDir(tenant); // no such project: 404 before anything else
    const { claims, pulls, callers, economicsConfig } = services;
    const at = { store, tenant, claims, pulls, ...(economicsConfig === undefined ? {} : { economicsConfig }) };
    await converse(req, res, tenant, (caller, name, args) => callTool(localDesk(at, caller), name, args), broke, (name, asked) => callers.note(dir, name, asked));
  } catch (e) {
    if (e instanceof Refusal) fail(res, e.status, CODE.request, e.message);
    else if (e instanceof URIError) fail(res, 400, CODE.request, t('The address cannot be decoded.', 'Адрес не декодируется.'));
    else broke(res, e);
  }
}
