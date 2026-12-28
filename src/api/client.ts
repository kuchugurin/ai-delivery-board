// The board API client, the only way to the network in the app. The answer is either data or an `ApiError` with a sentence
// for the screen and, when a write is refused, the fresh board from the file. Writes carry the session of the signed-in human.
import type { Board, Card, CardPatch, Milestone, ShelfId, StageId, WipStage } from '../domain/board';
import type { RequirementTurn } from '../domain/requirements';
import type { Checked, Together } from '../domain/together';
import type { ImportedMilestone, PlannedCard, TimelineChange } from '../domain/timeline';
import { lang, t } from '../i18n';
import type { DeviceAnswer, NewDevice } from './device';
import { askToSignIn, keepSession, sessionToken } from './session';
import type { ActivityEntry, ActivityReport } from '../../server/activity';
import type { BoardMeta } from '../../server/store';
import type { ListedTenant as TenantInfo } from '../../server/project-list';
import type { FirstSteps, Folder } from '../../server/first-steps';
import type { CommitState, GitView } from '../../server/git';
import type { Held } from '../../server/claims';
import type { SinceReturn } from '../../server/activity';
import type { HandOver } from '../../server/hand-overs';
import type { Guard, PullRef, PullsReport } from '../../server/pulls';
import type { EconomicsReport, HarnessId } from '../domain/economics';
import type { ProjectDates } from '../domain/dates';
import type { Book, BookWork } from '../domain/spending';
import type { CollectReport } from '../../server/usage/collect';
import type { SignInWays } from '../../server/sign-in';

export type { ActivityEntry, ActivityReport, BoardMeta, CollectReport, CommitState, EconomicsReport, FirstSteps, Folder, GitView, Guard, HandOver, Held, PullRef, PullsReport, SignInWays, SinceReturn, TenantInfo };

export interface BoardPayload {
  readonly board: Board;
  readonly meta: BoardMeta;
  readonly git: GitView;
  /** Cards an agent is working on right now. */
  readonly claims: Readonly<Record<string, Held>>;
  /** Of the cards that are ready to be accepted: who has checked them (domain/together.ts). A server says it in its list of what waits instead. */
  readonly checked?: Readonly<Record<string, Checked>>;
  /** The card this write was about. */
  readonly card?: Card;
  /** What git did, for a commit or a push. */
  readonly said?: string;
  /** The time zone the server counts days in; without it, that of this computer. */
  readonly zone?: string;
}

/** The last commits of the pull requests that were on the screen: number -> commit. Work is accepted together with the code the person saw. */
export type SeenCode = Readonly<Record<string, string>>;

/** What lies ahead in all the projects the person sees. */
export interface DatesPayload {
  /** The day the forecasts are counted from. */
  readonly today: string;
  readonly dates: readonly ProjectDates[];
  /** Projects whose board could not be read. */
  readonly unread: ReadonlyArray<{ readonly name: string; readonly why: string }>;
}

export interface TenantsPayload {
  readonly projects_root: string;
  readonly board_file: string;
  readonly tenants: TenantInfo[];
}

export interface FoldersPayload {
  /** Those with fresh work first. */
  readonly folders: readonly Folder[];
  /** Starts the board on another folder with projects; `null`: this board cannot be told in a command. */
  readonly elsewhere: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly payload: Partial<BoardPayload>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Another way to the server: a page that keeps its boards elsewhere sends the same requests by its own rules and answers in the same shape. */
export type Network = <T>(method: string, path: string, body?: unknown) => Promise<T>;
let network: Network | null = null;
export const setNetwork = (next: Network | null): void => {
  network = next;
};

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => (network === null ? here<T>(method, path, body) : network<T>(method, path, body));

async function here<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  const token = sessionToken();
  try {
    res = await fetch(path, {
      method,
      headers: {
        'Accept-Language': lang(),
        ...(token === null ? {} : { 'X-Kanban-Session': token }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(t('The board server does not answer. Is it running?', 'Сервер доски не отвечает. Он запущен?'), 0, 'network', {});
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: { code: string; message: string } }) | null;
  if (!res.ok || data === null) {
    const error = data?.error;
    // A late refusal of an old session must not end the new one.
    if (error?.code === 'sign_in_required' && sessionToken() === token) {
      keepSession(null);
      askToSignIn();
    }
    throw new ApiError(
      error?.message ?? t(`The server answered ${res.status}`, `Ответ сервера ${res.status}`),
      res.status,
      error?.code ?? 'http',
      (data ?? {}) as Partial<BoardPayload>,
    );
  }
  return data;
}

const tenantPath = (tenant: string) => `/api/tenants/${encodeURIComponent(tenant)}`;
const cardPath = (tenant: string, id: string) => `${tenantPath(tenant)}/cards/${encodeURIComponent(id)}`;

export const api = {
  session: () => request<{ signed_in: boolean }>('GET', '/api/session'),
  signIn: (proof: { code: string } | { password: string } | { device: DeviceAnswer }) => request<{ signed_in: boolean; token: string }>('POST', '/api/session', proof),
  signInWays: () => request<SignInWays>('GET', '/api/sign-in'),
  signInChallenge: () => request<{ challenge: string }>('POST', '/api/sign-in/challenge', {}),
  setPassword: (password: string) => request<SignInWays>('PUT', '/api/sign-in/password', { password }),
  dropPassword: () => request<SignInWays>('DELETE', '/api/sign-in/password'),
  addDevice: (device: NewDevice) => request<SignInWays>('POST', '/api/sign-in/devices', device),
  dropDevice: (id: string) => request<SignInWays>('DELETE', `/api/sign-in/devices/${id}`),
  signOut: () => request<{ signed_in: boolean }>('DELETE', '/api/session'),
  activity: (tenant: string) => request<{ activity: ActivityReport }>('GET', `${tenantPath(tenant)}/activity`),
  tenants: () => request<TenantsPayload>('GET', '/api/tenants'),
  setListed: (tenant: string, listed: boolean) => request<TenantsPayload>('PATCH', tenantPath(tenant), { listed }),
  folders: () => request<FoldersPayload>('GET', '/api/folders'),
  firstSteps: (tenant: string) => request<{ readonly first_steps: FirstSteps }>('GET', `${tenantPath(tenant)}/first-steps`),
  dates: () => request<DatesPayload>('GET', '/api/dates'),
  board: (tenant: string) => request<BoardPayload>('GET', `${tenantPath(tenant)}/board`),
  createCard: (tenant: string, version: number, card: CardPatch) =>
    request<BoardPayload & { readonly card: Card }>('POST', `${tenantPath(tenant)}/cards`, { base_version: version, card }),
  importPlan: (tenant: string, version: number, cards: readonly PlannedCard[], milestones: readonly ImportedMilestone[]) =>
    request<BoardPayload>('POST', `${tenantPath(tenant)}/import`, { base_version: version, cards, ...(milestones.length > 0 ? { milestones } : {}) }),
  updateCard: (tenant: string, version: number, id: string, patch: CardPatch, reason?: string, seen?: SeenCode) =>
    request<BoardPayload>('PATCH', cardPath(tenant, id), { base_version: version, patch, reason, seen }),
  moveCard: (tenant: string, version: number, id: string, stage: StageId, beforeId: string | null, reason?: string, seen?: SeenCode) =>
    request<BoardPayload>('POST', `${cardPath(tenant, id)}/move`, { base_version: version, stage, before_id: beforeId, reason, seen }),
  /** Several cards with one press. What has changed since that version, or is not calm, stays: the answer names it. `seen`: the code of all of them. */
  acceptTogether: (tenant: string, version: number, cards: readonly string[], seen: SeenCode) =>
    request<BoardPayload & Together>('POST', `${tenantPath(tenant)}/accept`, { base_version: version, cards, seen }),
  /** The card is accepted already, and there is other code in its pull request since. Only where the board keeps track of commits (PullRef.sha). */
  acceptCode: (tenant: string, id: string, seen: SeenCode) => request<BoardPayload>('POST', `${cardPath(tenant, id)}/code`, { seen }),
  shelveCard: (tenant: string, version: number, id: string, shelf: ShelfId, reason: string | null) =>
    request<BoardPayload>('POST', `${cardPath(tenant, id)}/shelve`, { base_version: version, shelf, reason }),
  /** Without the version: the number of the question says what is answered, and a closed one is refused. */
  answerQuestion: (tenant: string, id: string, question: number, answer: string) =>
    request<BoardPayload>('POST', `${cardPath(tenant, id)}/questions/${question}/answer`, { answer }),
  restoreCard: (tenant: string, version: number, id: string) =>
    request<BoardPayload>('POST', `${cardPath(tenant, id)}/restore`, { base_version: version }),
  deleteCard: (tenant: string, version: number, id: string) =>
    request<BoardPayload>('DELETE', `${cardPath(tenant, id)}?base_version=${version}`),
  setWip: (tenant: string, version: number, stage: WipStage, limit: number) =>
    request<BoardPayload>('PATCH', `${tenantPath(tenant)}/wip`, { base_version: version, stage, limit }),
  /** Change the words of a pinned requirement or drop it. */
  requirement: (tenant: string, version: number, id: string, turn: RequirementTurn) => request<BoardPayload>('POST', `${tenantPath(tenant)}/requirements/${encodeURIComponent(id)}`, { base_version: version, ...turn }),
  /** `version`: `null` for a date that moves, because it says itself what it was on the screen. */
  timeline: (tenant: string, version: number | null, change: TimelineChange) =>
    request<BoardPayload & { readonly milestone: Milestone | null }>('POST', `${tenantPath(tenant)}/timeline`, version === null ? change : { base_version: version, ...change }),
  commit: (tenant: string, id: string, index: string, head: string | null) =>
    request<BoardPayload>('POST', `${cardPath(tenant, id)}/commit`, { index, head }),
  push: (tenant: string, head: string | null) => request<BoardPayload>('POST', `${tenantPath(tenant)}/push`, { head }),
  /** `authors`: the agents that did the work. A server of an older version does not say. */
  handOvers: (tenant: string, id: string) => request<{ hand_overs: HandOver[]; authors?: string[]; since_return?: SinceReturn | null }>('GET', `${cardPath(tenant, id)}/hand-overs`),
  /** Cards whose hand-overs speak of it. */
  findHandOvers: (tenant: string, query: string) => request<{ cards: string[] }>('GET', `${tenantPath(tenant)}/hand-overs?q=${encodeURIComponent(query)}`),
  pulls: (tenant: string) => request<{ pulls: PullsReport }>('GET', `${tenantPath(tenant)}/pulls`),
  freeCard: (tenant: string, id: string) => request<BoardPayload>('DELETE', `${cardPath(tenant, id)}/claim`),
  economics: (tenant: string) => request<{ report: EconomicsReport }>('GET', `${tenantPath(tenant)}/economics`),
  spending: () => request<{ spending: Book }>('GET', '/api/spending'),
  spendingWork: () => request<{ work: BookWork[] }>('GET', '/api/spending/work'),
  /** `since`: `null` is as usual, from today or for always. */
  setSubscription: (harness: HarnessId, month: number, since: string | null) => request<{ spending: Book }>('PUT', '/api/subscriptions', { harness, month_usd: month, since }),
  collectUsage: () => request<{ collected: CollectReport }>('POST', '/api/usage/collect', {}),
};
